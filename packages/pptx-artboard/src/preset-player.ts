// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own frames of its presets that move, scale, turn, fade, uncover or recolour their
// shape or change its text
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
import { lettersOf, ownLetters } from './file-letters'
import { tint, tinted, tinting } from './preset-colours'
import {
  inLine,
  isShapeText,
  letterContext,
  letterCount,
  lettersWait,
  letterWait,
  styling,
} from './preset-letters'
import { maskPolygon, maskSteps, uncovers } from './preset-masks'

/**
 * opacity, x and y (page px), width and height (factors), turn (degrees), the text's size (a
 * factor), weight and underline (frame.ts `fs`, `fw`, `ul`), four numbers each for the fill or
 * text colour and the outline's, then the points of the clip polygon (%)
 */
type Sample = { o: number; v: number[]; waits?: true }

const REST = [1, 0, 0, 1, 1, 0, 1, 0, 0]
const TINT = REST.length
const MASK = TINT + 8
/** how far a value may be from PowerPoint's */
const TOLERANCE = [
  ...[0.004, 0.1, 0.1, 0.001, 0.001, 0.05],
  ...[0.001, 0.5, 0.5],
  ...[1, 1, 1, 0.01],
  ...[1, 1, 1, 0.01],
]
const MASK_TOLERANCE = 0.15
/** twice a screen's frames: between two samples of Spiral In a shape has turned a corner */
const FPS = 120
const MAX_SAMPLES = 3600

const ORIGIN = { x: 0, y: 0 }

const far = (a: number[], b: number[]) =>
  a.reduce(
    (most, n, i) => Math.max(most, Math.abs(n - b[i]!) / (TOLERANCE[i] ?? MASK_TOLERANCE)),
    0,
  )

/** when a behaviour starts, ends or passes one of its own keyframes or steps: a value may jump there */
function turns({ behaviors, durMs }: AnimEffectProgram): number[] {
  const at = behaviors.flatMap((b) => {
    const steps = 'steps' in b ? b.steps : 'frames' in b ? b.frames : []
    const n = (b.type === 'filter' && maskSteps(b.filter)) || 0
    return [0, 1, 2, ...steps.map((s) => s.tm), ...Array.from({ length: n }, (_, i) => i / n)].map(
      (k) => b.delay + (k ? k * b.dur : 0),
    )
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
  const colours = tinted(program, ctx.paint)
  const reveal = program.behaviors.find((b) => b.type === 'filter' && b.filter !== 'fade')
  const clip = (f: AnimFrame) => {
    if (reveal?.type !== 'filter') return []
    // not started, or done with
    const mask = f.masks[0] ?? { ...reveal, t: reveal.out ? 0 : 1 }
    // under content that slides (Peek) it stands still
    return maskPolygon(mask, box.width / box.height, ctx.seed).map(
      (v, i) => Math.round(100 * (v - 100 * (i % 2 ? f.innerDy / own.h : f.innerDx / own.w))) / 100,
    )
  }
  const at = ([ms, o]: [number, number]): Sample => {
    const f = animFrameAt(program, ms, own)
    // the player moves an element along its group's sides; under a mask, which lies along the
    // shape's own, it slides along those
    const by = rotatePoint({ x: f.dx * page.width, y: f.dy * page.height }, ORIGIN, -turned)
    const slid = rotatePoint(
      { x: f.innerDx * page.width, y: f.innerDy * page.height },
      ORIGIN,
      box.rotation,
    )
    return {
      o,
      v: [
        // the player shows an entrance's shape and hides an exit's itself
        blinks && f.visible === false ? 0 : f.opacity,
        by.x + slid.x,
        by.y + slid.y,
        f.scaleX,
        f.scaleY,
        f.rotationDeg,
        f.text?.size ?? 1,
        f.text?.bold === undefined ? 0 : f.text.bold ? 1 : -1,
        f.text?.underline ? 1 : 0,
        ...(['fc', 'sc'] as const).flatMap((field) => {
          const c = colours.find((t) => t.field === field)
          return c ? tint(program, f, c.target, c.own, ctx.scheme) : [0, 0, 0, 0]
        }),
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

/**
 * the samples of one letter, which waits for its turn: not there yet before its entrance, else
 * as it was, in whatever colour (a run's own, an earlier effect's)
 */
function waiting(list: Sample[], enters: boolean, tints: boolean, duration: number): Sample[] {
  const [first, ...rest] = list as [Sample, ...Sample[]]
  const v = enters ? [0, ...first.v.slice(1)] : [...REST, ...first.v.slice(TINT)]
  if (!tints && far(v, first.v) <= 1) return list
  // a letter that waits shows the last keyframe at 0, so its turn comes just after
  const o = Math.min(0.5, 0.1 / Math.max(1, duration))
  return [
    { o: 0, v, waits: true },
    { o, v, waits: true },
    { o, v: first.v },
    ...rest.filter((s) => s.o > o),
  ]
}

/** the samples as keyframes, with the fields that ever leave their rest */
function keyframesOf(list: Sample[], colours: ReturnType<typeof tinted>): MotionKeyframe[] {
  const moves = (...fields: number[]) =>
    list.some(({ v }) => fields.some((i) => Math.abs(v[i]! - REST[i]!) > TOLERANCE[i]!))
  const [fades, travels, sizes, turned] = [moves(0), moves(1, 2), moves(3, 4), moves(5)]
  const looks = (['fs', 'fw', 'ul'] as const).filter((_, i) => moves(6 + i))
  const clips = list[0]!.v.length > MASK
  if (![fades, travels, sizes, turned, clips, looks.length, colours.length].some(Boolean)) return []
  const even = list.every(({ v }) => Math.abs(v[3]! - v[4]!) < TOLERANCE[3]!)
  return list.map(({ o, v, waits }) => {
    const [opacity, x, y, w, h, rotate] = v as [number, number, number, number, number, number]
    return {
      o,
      ...(fades && { opacity }),
      ...(travels && { x, y }),
      ...(sizes && (even ? { scale: w } : { wh: [w, h] as [number, number] })),
      ...(turned && { rotate }),
      ...(clips && { polygon: v.slice(MASK) }),
      ...Object.fromEntries(looks.map((f) => [f, v[['fs', 'fw', 'ul'].indexOf(f) + 6]!])),
      ...Object.fromEntries(
        (waits ? [] : colours).map(({ field }) => {
          const at = field === 'fc' ? TINT : TINT + 4
          return [field, v.slice(at, at + 4)]
        }),
      ),
    }
  })
}

export const presetMotion: PptxPlayerModule['presetMotion'] = (a) => {
  const preset = keptPreset(a)
  const program = preset && presetProgram(preset.effect, preset.variant)
  if (!program) return ownLetters(a)
  const [cls] = a.pptxPreset!.split(':')
  const colours = tinting(program)
  const styled = styling(program)
  const duration = a.duration ?? 0
  const { by, wait } = lettersOf(a.pptxPreset) ?? {
    by: 'grapheme' as const,
    wait: letterWait(program, a.pptxPreset!, duration),
  }
  /** how many letters it plays on, one by one; 0: on the element */
  const letters = ({ type, text, warped }: EffectContext) =>
    wait === undefined || type !== 'text' || warped ? 0 : letterCount(text, by)
  let made: { ctx: EffectContext; list: Sample[] } | undefined
  const of = (ctx: EffectContext) => {
    if (made?.ctx !== ctx) {
      const list = letters(ctx)
        ? samples(program, letterContext(ctx), true)
        : samples(program, ctx, cls === 'emph')
      const waits = letters(ctx) && (wait || inLine(program))
      made = {
        ctx,
        list: waits ? waiting(list, cls === 'entr', colours.length > 0, duration) : list,
      }
    }
    return made.list
  }
  // a shape with text is a group here: the shape plays as one and its text by letters, and a
  // colour change is of all a group holds
  const inside = ({ kids = [], returns }: EffectContext) =>
    wait !== undefined && !inLine(program) && !returns && isShapeText(kids)
  const members = (ctx: EffectContext) =>
    (ctx.kids ?? []).flatMap(({ type }, index) =>
      inside(ctx) ||
      (styled && type === 'text') ||
      colours.some((b) =>
        type === 'text'
          ? b.target === 'text'
          : /^(?:shape|line)$/.test(type) && b.target !== 'text',
      )
        ? [{ index, at: 0, duration: ctx.duration }]
        : [],
    )
  return {
    ...((inLine(program) || wait !== undefined) && { members }),
    lasts: (text) =>
      letterCount(text) && wait !== undefined
        ? Math.max(1, duration) + lettersWait(wait, text, by)
        : duration,
    plays: (ctx) =>
      // a clip of a line without height or width shows nothing of it
      !(uncovers(program) && !(ctx.box.width && ctx.box.height)) &&
      (ctx.type === 'group'
        ? !(colours.length || styled) || members(ctx).length > 0
        : colours.length
          ? // a paragraph's colour is that of its letters: a whole element's paints all of it
            (!ctx.para || letters(ctx) > 0) &&
            tinted(program, ctx.paint).length > 0 &&
            of(ctx).every(({ v }) => !v.some(Number.isNaN))
          : !styled || letters(ctx) > 0),
    keyframes: (ctx) =>
      letters(ctx) || inside(ctx) ? [] : keyframesOf(of(ctx), tinted(program, ctx.paint)),
    runtime: (ctx) => {
      const n = letters(ctx)
      if (!n) return {}
      const kf = keyframesOf(of(ctx), tinted(program, ctx.paint))
      const i = inLine(program) && { i: true as const }
      return { seg: { by, n, kf, st: wait!, d: Math.max(1, duration), ...i } }
    },
    // PowerPoint leaves a shape where its effect ends: Credits above the slide
    holds: (ctx) =>
      cls !== 'exit' &&
      (colours.some((b) => !b.remove) || far(of(ctx).at(-1)!.v.slice(0, TINT), REST) > 1),
  }
}
