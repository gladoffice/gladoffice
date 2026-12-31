// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own frames of its presets that move, scale, turn, fade and uncover their shape
// (docs/spec/pptx-mapping.md, Animation presets), from the engine's reading of their time
// nodes. They depend on where the shape stands on the slide, so they are computed when the
// page's timeline is compiled. A chunk of its own (Artboard capabilities, `pptxPlayer`): it
// must not reach the engine's root, which holds the whole importer.
import type { PptxPlayerModule } from '@gladoffice/artboard/capabilities'
import type { MotionKeyframe } from '@gladoffice/artboard/animation/frame'
import type { EffectContext } from '@gladoffice/artboard/animation/registry'
import { rotatePoint } from '@gladoffice/artboard/utils/geometry'
import {
  animFrameAt,
  presetProgram,
  type AnimEffectProgram,
  type AnimFrame,
} from '@gladoffice/pptx-engine/anim-behaviors'
import { keptPreset } from './anim-presets'
import { maskPolygon } from './preset-masks'

/**
 * opacity, x and y (page px), width and height (factors), turn (degrees), then the points of
 * the clip polygon (%)
 */
type Sample = { o: number; v: number[] }

const REST = [1, 0, 0, 1, 1, 0]
const MASK = REST.length
/** how far a value may be from PowerPoint's */
const TOLERANCE = [0.004, 0.1, 0.1, 0.001, 0.001, 0.05]
const MASK_TOLERANCE = 0.15
/** twice a screen's frames: between two samples of Spiral In a shape has turned a corner */
const FPS = 120
const MAX_SAMPLES = 3600

const far = (a: number[], b: number[]) =>
  a.reduce(
    (most, n, i) => Math.max(most, Math.abs(n - b[i]!) / (TOLERANCE[i] ?? MASK_TOLERANCE)),
    0,
  )

/** when a behaviour starts, ends or passes one of its own keyframes: a value may jump there */
function turns({ behaviors, durMs }: AnimEffectProgram): number[] {
  const at = behaviors.flatMap((b) => {
    const steps = 'steps' in b ? b.steps : 'frames' in b ? b.frames : []
    return [0, 1, 2, ...steps.map((s) => s.tm)].map((k) => b.delay + (k ? k * b.dur : 0))
  })
  return [...new Set(at)].filter((ms) => ms > 0 && ms < durMs)
}

/** the samples linear interpolation cannot leave out (Douglas and Peucker), without the last */
function thinned(all: Sample[], from = 0, to = all.length - 1): Sample[] {
  const [a, b] = [all[from]!, all[to]!]
  let worst = 1
  let split = 0
  for (let i = from + 1; i < to; i++) {
    const s = all[i]!
    const k = (s.o - a.o) / (b.o - a.o || 1)
    const off = far(
      s.v,
      a.v.map((n, j) => n + (b.v[j]! - n) * k),
    )
    if (off > worst) [worst, split] = [off, i]
  }
  return split ? [...thinned(all, from, split), ...thinned(all, split, to)] : [a]
}

function samples(program: AnimEffectProgram, ctx: EffectContext, blinks: boolean): Sample[] {
  const { box, page, duration, turned = 0 } = ctx
  const own = {
    x: (box.x + box.width / 2) / page.width,
    y: (box.y + box.height / 2) / page.height,
    w: box.width / page.width,
    h: box.height / page.height,
  }
  const length = program.durMs || 1
  const reveal = program.behaviors.find((b) => b.type === 'filter' && b.filter !== 'fade')
  const clip = (f: AnimFrame) => {
    if (reveal?.type !== 'filter') return []
    // not started, or done with
    const mask = f.masks[0] ?? { ...reveal, t: reveal.out ? 0 : 1 }
    // under content that slides (Peek) it stands still
    return maskPolygon(mask, box.width / box.height, ctx.seed).map(
      (v, i) =>
        Math.round(100 * (v - 100 * (i % 2 ? f.innerDy / own.h : f.innerDx / own.w))) / 100,
    )
  }
  const at = ([ms, o]: [number, number]): Sample => {
    const f = animFrameAt(program, ms, own)
    // the player moves an element along its group's sides
    const by = rotatePoint(
      { x: (f.dx + f.innerDx) * page.width, y: (f.dy + f.innerDy) * page.height },
      { x: 0, y: 0 },
      -turned,
    )
    return {
      o,
      v: [
        // the player shows an entrance's shape and hides an exit's itself
        blinks && f.visible === false ? 0 : f.opacity,
        by.x,
        by.y,
        f.scaleX,
        f.scaleY,
        f.rotationDeg,
        ...clip(f),
      ],
    }
  }
  const n = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil((duration / 1000) * FPS)))
  const times: [number, number][] = [
    ...Array.from({ length: n + 1 }, (_, i): [number, number] => [(i / n) * length, i / n]),
    // just before and at the turn, at one moment: a jump stays a jump
    ...turns(program).flatMap((ms): [number, number][] => [
      [ms - 1e-3, ms / length],
      [ms, ms / length],
    ]),
  ]
  const all = times.sort((a, b) => a[0] - b[0]).map(at)
  // a polygon with other corners (Dissolve's next squares) is another picture, not a move
  const cuts = all.flatMap((s, i) => (i && s.v.length !== all[i - 1]!.v.length ? [i] : []))
  return [0, ...cuts].flatMap((from, k) => {
    const run = all.slice(from, cuts[k])
    return [...(run.length > 1 ? thinned(run) : []), run.at(-1)!]
  })
}

/** the samples as keyframes, with the fields that ever leave their rest */
function keyframesOf(list: Sample[]): MotionKeyframe[] {
  const moves = (...fields: number[]) =>
    list.some(({ v }) => fields.some((i) => Math.abs(v[i]! - REST[i]!) > TOLERANCE[i]!))
  const [fades, travels, sizes, turned] = [moves(0), moves(1, 2), moves(3, 4), moves(5)]
  const clips = list[0]!.v.length > MASK
  if (!fades && !travels && !sizes && !turned && !clips) return []
  const even = list.every(({ v }) => Math.abs(v[3]! - v[4]!) < TOLERANCE[3]!)
  return list.map(({ o, v: [opacity, x, y, w, h, rotate, ...polygon] }) => ({
    o,
    ...(fades && { opacity }),
    ...(travels && { x, y }),
    ...(sizes && (even ? { scale: w } : { wh: [w, h] as [number, number] })),
    ...(turned && { rotate }),
    ...(clips && { polygon }),
  }))
}

export const presetMotion: PptxPlayerModule['presetMotion'] = (a) => {
  const preset = keptPreset(a)
  const program = preset && presetProgram(preset.effect, preset.variant)
  if (!program) return undefined
  const [cls] = a.pptxPreset!.split(':')
  let made: { ctx: EffectContext; list: Sample[] } | undefined
  const of = (ctx: EffectContext) => {
    if (made?.ctx !== ctx) made = { ctx, list: samples(program, ctx, cls === 'emph') }
    return made.list
  }
  return {
    keyframes: (ctx) => keyframesOf(of(ctx)),
    // PowerPoint leaves a shape where its effect ends: Credits above the slide
    holds: (ctx) => cls !== 'exit' && far(of(ctx).at(-1)!.v.slice(0, MASK), REST) > 1,
  }
}
