// SPDX-License-Identifier: Apache-2.0
// Motion as finite CSS keyframes for a HyperFrames composition (docs/spec/video.md, 5,
// Export): each animated element of a scene sampled from the sampler (motion.md 1.7) at 30
// keyframes a second over its clip's window, the fields CSS carries written as the player
// writes them (keyframes.ts frameCss), the rest listed. Pure: strings in, strings out.
import { frameCss } from '../../animation/keyframes'
import type { MotionFrame } from '../../animation/frame'
import { sampleTimeline, type ElementState } from '../../animation/sample'
import { transitionFrame, transitionOrigin } from '../../animation/transition-frame'
import { chartPartRest, chartPartSelector } from '../../animation/chart-parts'
import type { Step, Timeline } from '../../animation/timeline'
import { cssColour, paintOn } from '../../animation/effects/keyframes-colour'
import { parseColor } from '../../utils/color'

/** keyframes a second the export samples motion at */
const KEYFRAME_RATE = 30

/** what CSS keyframes cannot carry, by what it is (the notice names the elements) */
export type Lossy = 'segments' | 'pieces' | 'parts' | 'count' | 'other'

/** the MotionFrame fields `frameCss` writes; any other field moving is lost */
const CARRIED = new Set<string>([
  'opacity',
  'x',
  'y',
  'xp',
  'yp',
  'scale',
  'squash',
  'sx',
  'sy',
  'rotate',
  'rx',
  'ry',
  'pz',
  'inset',
  'circle',
  'ellipse',
  'round',
  'polygon',
  'bright',
  'gray',
  'sepia',
  'blur',
  'saturate',
  'contrast',
  'hue',
  'lift',
  'plates',
  'skew',
  'wh',
  // colour keyframes, as custom properties the painted nodes read (custom-motion-extras.md
  // 12.9); a gradient's stops (`gc`) are left out
  'fc',
  'sc',
])
/** fields of a sampled state that are not motion */
const STATE = new Set(['visible', 'out', 'base', 'text', 'pieces', 'segments'])

/** each CSS property at rest, so every keyframe names every property the element moves */
export const REST: Record<string, string> = {
  translate: '0px 0px',
  scale: '1',
  rotate: '0deg',
  transform: 'perspective(1600px) rotateX(0deg) rotateY(0deg)',
  'clip-path': 'inset(0% 0% 0% 0%)',
  filter: 'none',
}

/** seconds as HyperFrames writes them: up to three decimals */
export const seconds = (ms: number): string => String(Math.round(ms) / 1000)

/** a CSS string's content: quotes, backslashes and line breaks escaped */
const cssString = (s: string): string =>
  s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\n\r\f]/g, '\\a ')

const pct = (o: number) => `${Math.round(o * 100000) / 1000}%`

/**
 * `@keyframes name` of `frames` (each a time share 0–1 and its declarations): a frame equal
 * to both its neighbours is left out, as linear interpolation draws it the same
 */
function keyframesRule(name: string, frames: { o: number; css: Record<string, string> }[]) {
  const text = frames.map((f) =>
    Object.entries(f.css)
      .map(([k, v]) => `${k}:${v}`)
      .join(';'),
  )
  const kept = frames.filter(
    (_, i) =>
      i === 0 || i === frames.length - 1 || text[i] !== text[i - 1] || text[i] !== text[i + 1],
  )
  const body = kept
    .map((f) => {
      const i = frames.indexOf(f)
      return `${pct(f.o)}{${text[i]}}`
    })
    .join('')
  return `@keyframes ${name}{${body}}`
}

/** the times (ms from `from`) a window of `duration` ms is sampled at: 30 a second and its end */
function sampleTimes(duration: number): number[] {
  const n = Math.max(1, Math.ceil((duration / 1000) * KEYFRAME_RATE))
  return Array.from({ length: n + 1 }, (_, i) => Math.min(duration, (i * 1000) / KEYFRAME_RATE))
}

/** what a sampled state moves that CSS keyframes do not carry */
export function lossOf(key: string, st: ElementState): Lossy | null {
  // a chart's focus parts are carried (chart-parts.ts chartPartSelector); other parts are not
  if (key.includes('@') && !chartPartSelector(key.split('@')[1]!)) return 'parts'
  if (st.segments?.length) return 'segments'
  if (st.pieces?.length) return 'pieces'
  if (st.text !== undefined) return 'count'
  for (const [k, v] of Object.entries(st)) {
    if (STATE.has(k) || CARRIED.has(k) || v === undefined) continue
    // a field at rest (no draw yet, no glow) loses nothing
    if (
      typeof v === 'number' &&
      (v === 0 || (k === 'draw' && v === 1) || (k === 'fill' && v === 1))
    )
      continue
    return 'other'
  }
  return null
}

/** the declarations of one sampled state: hidden is opacity 0 */
export function stateCss(st: ElementState | undefined): Record<string, string> {
  if (!st) return {}
  if (!st.visible) return { opacity: '0' }
  return frameCss(st as MotionFrame, st.base)
}

/** the custom properties a colour step's painted nodes read: the fill and the stroke colour */
const PAINT_VARS = { fc: '--glad-fill', sc: '--glad-stroke' } as const

/** a state's colours as those custom properties */
function colourCss(st: ElementState | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [f, v] of Object.entries(PAINT_VARS) as [keyof typeof PAINT_VARS, string][])
    if (st?.visible && st[f]) out[v] = cssColour(st[f]!)
  return out
}

/**
 * The rules that paint an element's nodes from its colour properties, as the player finds
 * them (player.ts `painted`): fill and stroke attributes in its own colours, its text box
 */
function paintRules(target: string, paint: NonNullable<Step['paint']>): string[] {
  const not = ':not([data-run]):not(mask *,clipPath *,marker *,pattern *,filter *)'
  const attr = (name: string, c: string) => `${target} [${name}="${cssString(c)}" i]${not}`
  const out: string[] = []
  const rule = (sel: string[], prop: string, v: string, own: string) =>
    out.push(`${sel.join(',')}{${prop}:var(${v},${own})}`)
  const { fill, stroke } = paint
  if (fill && /^[#\w(),.\s%]+$/.test(fill)) {
    rule([attr('fill', fill)], 'fill', PAINT_VARS.fc, fill)
    if (paint.text) {
      // the text box's style as written and as the browser writes it back (rgb(r, g, b))
      const c = parseColor(fill)
      const rgb =
        c && (c.a < 1 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})` : `rgb(${c.r}, ${c.g}, ${c.b})`)
      const forms = [`color:${cssString(fill)}`, ...(rgb ? [`color: ${rgb}`] : [])]
      rule(
        forms.flatMap((f) => [
          `${target} [style^="${f}" i]${not}`,
          `${target} [style*=";${f}" i]${not}`,
          `${target} [style*="; ${f}" i]${not}`,
        ]),
        'color',
        PAINT_VARS.fc,
        fill,
      )
    }
  }
  if (stroke && /^[#\w(),.\s%]+$/.test(stroke)) {
    rule([attr('stroke', stroke)], 'stroke', PAINT_VARS.sc, stroke)
    if (paint.line) rule([attr('fill', stroke)], 'fill', PAINT_VARS.sc, stroke)
  }
  return out
}

/** one letter's frame, its look written as the player writes it (player.ts `css`) */
function letterCss(f: MotionFrame = {}): Record<string, string> {
  const out = frameCss(f)
  if (f.fs !== undefined) out['font-size'] = `${Math.round(f.fs * 1000) / 1000}em`
  if (f.fw !== undefined) out['font-weight'] = f.fw ? (f.fw > 0 ? '700' : '400') : 'inherit'
  if (f.ul !== undefined) out['text-decoration-line'] = f.ul ? 'underline' : 'none'
  if (f.fc) out.color = cssColour(f.fc)
  return out
}
const LETTER_REST: Record<string, string> = {
  ...REST,
  opacity: '1',
  'font-size': '1em',
  'text-decoration-line': 'none',
}

/** the keyframes of each letter of the text `key`, from the letters of each frame */
function letterRules(
  key: string,
  frames: { o: number; letters: MotionFrame[] }[],
  opts: { scope: string; name: string; duration: number },
): string[] {
  const n = Math.max(...frames.map((f) => f.letters.length))
  return Array.from({ length: n }, (_, k) => {
    const own = frames.map(({ o, letters }) => ({ o, css: letterCss(letters[k]) }))
    const props = new Set(own.flatMap((f) => Object.keys(f.css)))
    if (!props.size) return []
    for (const f of own) for (const p of props) f.css[p] ??= LETTER_REST[p] ?? 'inherit'
    const name = `${opts.name}-${k}`
    return [
      keyframesRule(name, own),
      `${opts.scope} [data-letter="${cssString(`${key}~${k}`)}"]` +
        `{animation:${name} ${Math.round(opts.duration)}ms linear 0ms 1 both}`,
    ]
  }).flat()
}

export interface ElementWindow {
  /** ms on the scene's clock where the window starts (its clip's start) */
  start: number
  duration: number
}

interface SceneMotion {
  /** keyframes and the rules that play them */
  css: string
  /** element ids (a paragraph's key `id#n` as its element) with what they lose */
  lossy: Map<string, Lossy>
}

/**
 * The CSS of a scene's motion. `scope` selects the scene's clip (`#scene-1`), `windowOf`
 * gives an element's window (a timed element: its own clip; any other: the scene's clip),
 * `name` prefixes the keyframes' names.
 */
export function sceneMotion(
  timeline: Timeline,
  opts: {
    scope: string
    name: string
    clicks?: number[]
    texts?: Map<string, string>
    /** the elements with an outset: their clips in the margin box (masks-blend.md 10.2) */
    boxed?: ReadonlySet<string>
    /** the turned elements: a keyframe's `transform` replaces the one that turns them */
    turns?: ReadonlyMap<string, number>
    /** the texts whose letters the markup names (remotion/letters.ts) */
    lettered?: ReadonlyMap<string, unknown>
    sceneWindow: ElementWindow
    windowOf?: (id: string) => ElementWindow | undefined
  },
): SceneMotion {
  const lossy = new Map<string, Lossy>()
  const css: string[] = []
  // which keys move, and over which window: sampled once over the whole scene clip first
  const scene = opts.sceneWindow
  const keys = new Set<string>()
  const at = (t: number) => sampleTimeline(timeline, t, { clicks: opts.clicks, texts: opts.texts })
  const sceneStates = sampleTimes(scene.duration).map((t) => at(scene.start + t))
  for (const states of sceneStates) {
    for (const [key, st] of states) {
      keys.add(key)
      const loss = lossOf(key, opts.lettered?.has(key) ? { ...st, segments: undefined } : st)
      if (loss) lossy.set(key.split('@')[0]!, lossy.get(key.split('@')[0]!) ?? loss)
    }
  }
  let n = 0
  for (const key of [...keys].sort()) {
    const [owner, part] = key.split('@') as [string, string | undefined]
    const partSel = part === undefined ? '' : chartPartSelector(part)
    if (partSel === null) continue
    const [id, para] = owner.split('#') as [string, string | undefined]
    const win = opts.windowOf?.(id) ?? scene
    const own = win !== scene
    const frames = sampleTimes(win.duration).map((t, i) => {
      const st = (own ? at(win.start + t) : sceneStates[i]!).get(key)
      return {
        o: win.duration > 0 ? t / win.duration : 1,
        css: { ...stateCss(st), ...colourCss(st) },
        letters: st?.segments ?? [],
      }
    })
    if (opts.lettered?.has(key)) {
      const name = `${opts.name}-${++n}`
      css.push(...letterRules(key, frames, { scope: opts.scope, name, duration: win.duration }))
    }
    const paint = para === undefined && part === undefined ? paintOn(timeline, id) : undefined
    // every property any frame names, in every frame (missing: at rest)
    const props = new Set(frames.flatMap((f) => Object.keys(f.css)))
    if (!props.size) continue
    const base = part === undefined ? opacityBase(timeline, id) : chartPartRest(part)
    // a colour before its step starts is the element's own
    const own0 = (p: string) =>
      p === PAINT_VARS.fc ? paint?.fill : p === PAINT_VARS.sc ? paint?.stroke : undefined
    for (const f of frames)
      for (const p of props)
        f.css[p] ??= p === 'opacity' ? String(base) : (REST[p] ?? own0(p) ?? 'initial')
    // nothing moves: the element is as the markup draws it
    const first = JSON.stringify(frames[0]!.css)
    const atRest = Object.entries(frames[0]!.css).every(([p, v]) =>
      p === 'opacity' ? v === String(base) : REST[p] === v,
    )
    if (atRest && frames.every((f) => JSON.stringify(f.css) === first)) continue
    if (para === undefined && opts.boxed?.has(id))
      for (const f of frames) f.css['clip-path'] &&= `${f.css['clip-path']} margin-box`
    const turn = para === undefined && part === undefined && opts.turns?.get(id)
    if (turn && props.has('transform'))
      for (const f of frames) f.css.transform = `rotate(${turn}deg) ${f.css.transform}`
    const name = `${opts.name}-${++n}`
    css.push(keyframesRule(name, frames))
    const target =
      `${opts.scope} [data-el-id="${cssString(id)}"]` +
      (para !== undefined ? ` [data-para-index="${cssString(para)}"]` : '') +
      (partSel ? ` ${partSel}` : '')
    css.push(`${target}{animation:${name} ${Math.round(win.duration)}ms linear 0ms 1 both}`)
    if (paint && (props.has(PAINT_VARS.fc) || props.has(PAINT_VARS.sc)))
      css.push(...paintRules(target, paint))
  }
  return { css: css.join('\n'), lossy }
}

/** an element's own opacity, as its steps carry it */
export function opacityBase(timeline: Timeline, id: string): number {
  for (const group of [
    timeline.auto,
    ...timeline.clicks,
    timeline.loops ?? [],
    timeline.camera ?? [],
  ])
    for (const s of group) if (s.id === id && s.base !== undefined) return s.base
  return 1
}

/**
 * The incoming scene's transition as keyframes on its clip: `name`, the rule playing it on
 * `scope` for `duration` ms
 */
export function transitionCss(
  scope: string,
  name: string,
  tr: { effect: string; duration: number; params?: Record<string, unknown> },
): string {
  const frames = sampleTimes(tr.duration).map((t) => ({
    o: tr.duration > 0 ? t / tr.duration : 1,
    css: frameCss(transitionFrame(tr.effect, tr.duration, t, tr.params)),
  }))
  const props = new Set(frames.flatMap((f) => Object.keys(f.css)))
  for (const f of frames) for (const p of props) f.css[p] ??= p === 'opacity' ? '1' : REST[p]!
  const origin = transitionOrigin(tr.effect)
  return (
    keyframesRule(name, frames) +
    `\n${scope}{animation:${name} ${Math.round(tr.duration)}ms linear 0ms 1 both` +
    (origin ? `;transform-origin:${origin}` : '') +
    '}'
  )
}
