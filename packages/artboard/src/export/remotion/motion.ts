// SPDX-License-Identifier: Apache-2.0
// Motion in a Remotion project (docs/spec/video.md, 13): each scene's timeline sampled at
// every frame (the sampler, as the HyperFrames writer samples it), and an element whose
// motion moves only opacity, position, scale and rotation written as `interpolate()` calls
// on the scene's frame; anything else is left out (the element stays as the markup draws
// it). Pure: strings out.
import type { MotionFrame } from '../../animation/frame'
import { frameCss } from '../../animation/keyframes'
import { sampleTimeline, type ElementState } from '../../animation/sample'
import type { Timeline } from '../../animation/timeline'
import { transitionFrame, transitionOrigin } from '../../animation/transition-frame'
import { lossOf, opacityBase, REST, stateCss, type Lossy } from '../hyperframes/motion'

export const FPS = 30
/** ms as frames at 30 fps */
export const frames = (ms: number): number => Math.round((ms * FPS) / 1000)

/** the options every generated `interpolate` call passes */
export const CLAMP = "{ extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }"

const r = (n: number) => Math.round(n * 1e4) / 1e4

/** the simple fields of one sampled frame */
interface Simple {
  opacity: number
  x: number
  y: number
  xp: number
  yp: number
  scale: number
  rotate: number
  /** factors along the element's own sides (frame.ts `wh`) */
  w: number
  h: number
}
const AT_REST = { ...{ x: 0, y: 0, xp: 0, yp: 0 }, ...{ scale: 1, rotate: 0, w: 1, h: 1 } }
const SIMPLE_REST: Simple = { opacity: 1, ...AT_REST }

/**
 * A series (one value per frame from 0) as a JS expression on `frame`: a number when it
 * never changes, else `interpolate` over the points where its slope changes
 */
export function seriesExpr(values: number[], offset = 0): string {
  const v = values.map(r)
  if (v.every((x) => x === v[0])) return String(v[0] ?? 0)
  const keep = v
    .map((x, i) => i)
    .filter((i) => i === 0 || i === v.length - 1 || r(v[i]! - v[i - 1]!) !== r(v[i + 1]! - v[i]!))
  const input = keep.map((i) => i + offset)
  return `interpolate(frame, [${input.join(', ')}], [${keep.map((i) => v[i]).join(', ')}], CLAMP)`
}

/**
 * The style expressions of simple series: only what moves or is not at rest. `turn`: the
 * element's own rotation, which the `transform` written here replaces
 */
export function simpleStyle(series: Simple[], turn = 0): Record<string, string> {
  const out: Record<string, string> = {}
  const col = (k: keyof Simple) => series.map((s) => s[k])
  const still = (k: keyof Simple, rest: number) => col(k).every((x) => r(x) === rest)
  const expr = (k: keyof Simple) => seriesExpr(col(k))
  /** a template part: a plain number inline, an expression in `${}` */
  const part = (e: string) => (/^-?[\d.]+$/.test(e) ? e : `\${${e}}`)
  const base = series[0]?.opacity ?? 1
  if (!col('opacity').every((x) => r(x) === r(base)) || r(base) !== 1) out.opacity = expr('opacity')
  const len = (px: keyof Simple, pc: keyof Simple) =>
    still(pc, 0) ? `${part(expr(px))}px` : `calc(${part(expr(pc))}% + ${part(expr(px))}px)`
  if (!(['x', 'y', 'xp', 'yp'] as const).every((k) => still(k, 0)))
    out.translate = `\`${len('x', 'xp')} ${len('y', 'yp')}\``
  if (!still('scale', 1)) out.scale = `\`${part(expr('scale'))}\``
  if (!still('rotate', 0)) out.rotate = `\`${part(expr('rotate'))}deg\``
  if (!still('w', 1) || !still('h', 1))
    out.transform = `\`${turn ? `rotate(${turn}deg) ` : ''}scale(${part(expr('w'))}, ${part(expr('h'))})\``
  return out
}

/** whether a frame's CSS moves anything but opacity, translate, a plain scale and rotate */
function complex(css: Record<string, string>): boolean {
  return Object.entries(css).some(([p, v]) => {
    if (p === 'opacity' || p === 'translate' || p === 'rotate') return false
    if (p === 'scale') return v.includes(' ')
    return REST[p] !== v
  })
}

export function simpleOf(st: ElementState | undefined, base: number): Simple {
  if (!st) return { opacity: base, ...AT_REST }
  if (!st.visible) return { opacity: 0, ...AT_REST }
  return {
    opacity: st.opacity !== undefined ? st.opacity * (st.base ?? 1) : base,
    x: st.x ?? 0,
    y: st.y ?? 0,
    xp: st.xp ?? 0,
    yp: st.yp ?? 0,
    scale: st.scale ?? 1,
    rotate: st.rotate ?? 0,
    w: st.wh?.[0] ?? 1,
    h: st.wh?.[1] ?? 1,
  }
}

interface SceneStyles {
  /** element (`id`) and paragraph (`id#n`) styles: property → JS expression */
  styles: Map<string, Record<string, string>>
  /** element ids with what they lose */
  lossy: Map<string, Lossy>
  /** the letters of each frame of the texts in `lettered` that lose nothing */
  letters: Map<string, MotionFrame[][]>
}

/**
 * A scene's motion over `length` frames. `windowOf` gives a timed element's frames on the
 * scene's clock (its own `Sequence`): outside it the element is not mounted, so its values
 * there are held from the window's edges.
 */
export function sceneStyles(
  timeline: Timeline,
  opts: {
    length: number
    clicks?: number[]
    texts?: Map<string, string>
    windowOf?: (id: string) => { from: number; to: number } | undefined
    /** the texts written letter by letter (letters.ts) */
    lettered?: ReadonlyMap<string, unknown>
    /** the turned elements' own rotation, by id */
    turns?: ReadonlyMap<string, number>
  },
): SceneStyles {
  const states = Array.from({ length: opts.length + 1 }, (_, f) =>
    sampleTimeline(timeline, (f * 1000) / FPS, { clicks: opts.clicks, texts: opts.texts }),
  )
  const keys = new Set<string>()
  for (const s of states) for (const k of s.keys()) keys.add(k)
  const styles = new Map<string, Record<string, string>>()
  const lossy = new Map<string, Lossy>()
  const letters = new Map<string, MotionFrame[][]>()
  const lose = (id: string, what: Lossy) => lossy.set(id, lossy.get(id) ?? what)
  for (const key of [...keys].sort()) {
    const id = key.split(/[#@]/)[0]!
    if (key.includes('@')) {
      lose(id, 'parts')
      continue
    }
    const win = opts.windowOf?.(id)
    const at = (f: number) =>
      states[win ? Math.min(Math.max(f, win.from), Math.max(win.from, win.to - 1)) : f]!.get(key)
    let loss: Lossy | null = null
    for (let f = 0; f < states.length && !loss; f++) {
      let st = at(f)
      if (!st) continue
      st = { ...st, wh: undefined, ...(opts.lettered?.has(key) && { segments: undefined }) }
      // colour keyframes are not written as interpolate() calls (custom-motion-extras.md 12.9)
      loss = lossOf(key, st) ?? (complex(stateCss(st)) || st.fc || st.sc ? 'other' : null)
    }
    if (loss) {
      lose(id, loss)
      continue
    }
    const base = opacityBase(timeline, id)
    const series = states.map((_, f) => simpleOf(at(f), base))
    const style = simpleStyle(series, opts.turns?.get(key))
    if (Object.keys(style).length) styles.set(key, style)
    if (opts.lettered?.has(key))
      letters.set(
        key,
        states.map((_, f) => at(f)?.segments ?? []),
      )
  }
  for (const id of lossy.keys())
    for (const map of [styles, letters])
      for (const key of map.keys()) if (key.split('#')[0] === id) map.delete(key)
  return { styles, lossy, letters }
}

/**
 * A scene's entering transition as style expressions on the scene's frame, or null when it
 * moves more than opacity, position, scale and rotation
 */
export function transitionStyle(tr: {
  effect: string
  duration: number
  params?: Record<string, unknown>
}): Record<string, string> | null {
  const n = Math.max(1, frames(tr.duration))
  const series: Simple[] = []
  for (let f = 0; f <= n; f++) {
    const t = Math.min(tr.duration, (f * 1000) / FPS)
    const fr: MotionFrame = transitionFrame(tr.effect, tr.duration, t, tr.params)
    if (Object.entries(fr).some(([k, v]) => v !== undefined && !(k in SIMPLE_REST))) return null
    if (complex(frameCss(fr))) return null
    series.push({
      opacity: fr.opacity ?? 1,
      x: fr.x ?? 0,
      y: fr.y ?? 0,
      xp: fr.xp ?? 0,
      yp: fr.yp ?? 0,
      scale: fr.scale ?? 1,
      rotate: fr.rotate ?? 0,
      w: 1,
      h: 1,
    })
  }
  const style = simpleStyle(series)
  const origin = transitionOrigin(tr.effect)
  if (origin && (style.scale || style.rotate)) style.transformOrigin = JSON.stringify(origin)
  return style
}
