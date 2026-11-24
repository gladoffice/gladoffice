// SPDX-License-Identifier: Apache-2.0
// The HyperFrames import's messages with the content origin's `measure-hyperframes` page
// (docs/spec/video.md, 5, An untrusted file; docs/spec/architecture.md, Outside content).
// The app sends a cleaned page; the page answers with plain measurements, which the app
// takes only after every field is checked here. Pure, and bundled into the page too.
import type {
  CssAnimation,
  CssKeyframe,
  ImportNote,
  MeasuredComposition,
  MeasuredNode,
} from './read'

/** the answer's message type */
export const MEASURED = 'gladoffice-measured'

/** what the app sends the measuring page (inside `{ type: 'gladoffice-content', … }`) */
export interface MeasureRequest {
  /** the cleaned page (./import.ts cleanComposition) */
  html: string
  /** the composition's name, from its file */
  name: string
  /** what the cleaning left out */
  notes: ImportNote[]
}

/** what the measuring page answers its parent */
export type MeasureAnswer =
  | { type: typeof MEASURED; measured: MeasuredComposition }
  | { type: typeof MEASURED; error: string }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown): v is string => typeof v === 'string'
const HEX = /^#[0-9a-f]{3,8}$/i
/** a picture's or clip's source: its bytes, never an address */
const DATA_SOURCE = /^data:(?:image|audio|video)\/[a-z0-9.+-]+[;,]/i
const NODE_KINDS = new Set(['text', 'image', 'video', 'audio', 'box'])
const ALIGNS = new Set(['left', 'center', 'right', 'justify'])
const DIRECTIONS = new Set(['normal', 'reverse', 'alternate', 'alternate-reverse'])

/** a note of the import's report, or null */
function note(v: unknown): ImportNote | null {
  if (!isObj(v)) return null
  switch (v.kind) {
    case 'script':
      return typeof v.gsap === 'boolean' ? { kind: 'script', gsap: v.gsap } : null
    case 'remote':
      return num(v.count) ? { kind: 'remote', count: v.count } : null
    case 'unsupported':
      return str(v.name) && str(v.what) ? { kind: 'unsupported', name: v.name, what: v.what } : null
    case 'lottie':
    case 'canvas':
    case 'cut':
      return str(v.name) ? { kind: v.kind, name: v.name } : null
    default:
      return null
  }
}
const notes = (v: unknown): ImportNote[] =>
  Array.isArray(v) ? v.map(note).filter((n): n is ImportNote => !!n) : []

function animation(v: unknown): CssAnimation | null {
  if (!isObj(v) || !str(v.name) || !num(v.duration) || !num(v.delay)) return null
  // endless: Infinity (a structured clone keeps it)
  if (typeof v.iterations !== 'number' || Number.isNaN(v.iterations) || v.iterations < 0)
    return null
  if (!str(v.direction) || !DIRECTIONS.has(v.direction) || !str(v.easing)) return null
  return {
    name: v.name,
    duration: v.duration,
    delay: v.delay,
    iterations: v.iterations,
    direction: v.direction as CssAnimation['direction'],
    easing: v.easing,
  }
}

function keyframes(v: unknown): Record<string, CssKeyframe[]> {
  const out: Record<string, CssKeyframe[]> = {}
  if (!isObj(v)) return out
  for (const [name, frames] of Object.entries(v)) {
    if (!Array.isArray(frames)) continue
    out[name] = frames.flatMap((f) => {
      if (!isObj(f) || !num(f.offset) || !isObj(f.style)) return []
      const style: Record<string, string> = {}
      for (const [prop, value] of Object.entries(f.style)) if (str(value)) style[prop] = value
      return [{ offset: Math.min(1, Math.max(0, f.offset)), style }]
    })
  }
  return out
}

/** one measured element, only its known fields; null when it is not one */
function node(v: unknown): MeasuredNode | null {
  if (!isObj(v) || !str(v.kind) || !NODE_KINDS.has(v.kind)) return null
  const b = v.box
  if (!isObj(b) || ![b.x, b.y, b.width, b.height, b.rotation].every(num)) return null
  const kind = v.kind as MeasuredNode['kind']
  const out: MeasuredNode = {
    kind,
    box: {
      x: b.x as number,
      y: b.y as number,
      width: b.width as number,
      height: b.height as number,
      rotation: b.rotation as number,
    },
    animations: Array.isArray(v.animations)
      ? v.animations.map(animation).filter((a): a is CssAnimation => !!a)
      : [],
  }
  if (str(v.name)) out.name = v.name
  if (isObj(v.time) && num(v.time.start))
    out.time = {
      start: v.time.start,
      ...(num(v.time.duration) ? { duration: v.time.duration } : {}),
    }
  if (num(v.opacity)) out.opacity = Math.min(1, Math.max(0, v.opacity))
  if (kind === 'image' || kind === 'video' || kind === 'audio') {
    if (!str(v.src) || !DATA_SOURCE.test(v.src)) return null
    out.src = v.src
    if (str(v.mime)) out.mime = v.mime
  }
  if ((kind === 'video' || kind === 'audio') && isObj(v.media)) {
    const m = v.media
    out.media = {
      sound: m.sound === true,
      ...(num(m.volume) ? { volume: m.volume } : {}),
      ...(num(m.mediaStart) ? { mediaStart: m.mediaStart } : {}),
      ...(num(m.fadeIn) ? { fadeIn: m.fadeIn } : {}),
      ...(num(m.fadeOut) ? { fadeOut: m.fadeOut } : {}),
      ...(m.loop === true ? { loop: true } : {}),
      ...(num(m.rate) ? { rate: m.rate } : {}),
      ...(m.muted === true ? { muted: true } : {}),
    }
  }
  if (kind === 'box') {
    if (str(v.fill) && HEX.test(v.fill)) out.fill = v.fill
    const s = v.stroke
    if (isObj(s) && str(s.color) && HEX.test(s.color) && num(s.width))
      out.stroke = { color: s.color, width: s.width }
  }
  if (kind === 'text') {
    const f = v.font
    if (!str(v.text) || !isObj(f)) return null
    if (![f.size, f.weight, f.lineHeight, f.letterSpacing].every(num)) return null
    if (!str(f.family) || !str(f.color) || !HEX.test(f.color) || typeof f.italic !== 'boolean')
      return null
    out.text = v.text
    out.font = {
      family: f.family,
      size: f.size as number,
      weight: f.weight as number,
      italic: f.italic,
      color: f.color,
      align: (str(f.align) && ALIGNS.has(f.align) ? f.align : 'left') as 'left',
      lineHeight: f.lineHeight as number,
      letterSpacing: f.letterSpacing as number,
    }
  }
  return out
}

/**
 * A measured composition from the content origin, field by field: its known fields only,
 * an element that is not well formed (or whose source is not a `data:` picture, sound or
 * video) dropped; null when the whole is not one
 */
export function asMeasured(v: unknown): MeasuredComposition | null {
  if (!isObj(v) || !num(v.width) || !num(v.height) || v.width <= 0 || v.height <= 0) return null
  if (!str(v.name) || !Array.isArray(v.nodes)) return null
  return {
    width: v.width,
    height: v.height,
    ...(num(v.duration) && v.duration > 0 ? { duration: v.duration } : {}),
    name: v.name,
    nodes: v.nodes.map(node).filter((n): n is MeasuredNode => !!n),
    keyframes: keyframes(v.keyframes),
    notes: notes(v.notes),
  }
}

/** the request the measuring page takes; null for anything else */
export function asMeasureRequest(v: unknown): MeasureRequest | null {
  if (!isObj(v) || !str(v.html) || !str(v.name)) return null
  return { html: v.html, name: v.name, notes: notes(v.notes) }
}
