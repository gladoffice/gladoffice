// SPDX-License-Identifier: Apache-2.0
// Reading a HyperFrames composition (docs/spec/video.md, 5, Import), the pure half: what a
// file is, its files, the clips' times (numbers and `clip-id ± s` expressions, local to the
// composition that holds them), CSS transforms and keyframes as the keyframes effect's, and
// a measured composition (./measure.ts lays it out on the content origin) as a video
// document of one scene. Written from the format's public documentation.
import { strFromU8 } from 'fflate'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import type { ArtboardDocument, AudioClip, CanvasElement, ElementAnimation } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { createMedia } from '../../media/media'
import { uid } from '../../utils/id'
import {
  clampSceneLength,
  clampTime,
  CLIPS_GUARD,
  sanitizeMediaClip,
  sceneLength,
  VIDEO_MAX,
} from '../../video/model'
import {
  KEYFRAME_REST,
  MAX_KEYFRAMES,
  keyframesParam,
  type Keyframe,
} from '../../animation/effects/keyframes'
import type { ClipTime } from './clips'

export { clipsOf, resolveClipTimes, type ClipTime } from './clips'

/** a root of a composition: an element with `data-composition-id` */
const ROOT = /<[a-z][a-z0-9-]*\s[^>]*\bdata-composition-id\s*=/i

const isZip = (b: Uint8Array) =>
  b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4

/** the index page of a zip: `index.html`, else the only `.html` file at its top */
function zipIndex(files: Record<string, Uint8Array>): string | null {
  const names = Object.keys(files).filter((n) => !n.endsWith('/') && !n.startsWith('__MACOSX/'))
  const index = names.find((n) => /(^|\/)index\.html?$/i.test(n) && n.split('/').length <= 2)
  if (index) return index
  const html = names.filter((n) => /\.html?$/i.test(n))
  return html.length === 1 ? html[0]! : null
}

/** whether `input` (an HTML text, or a file's bytes: HTML or a zip) holds a composition */
export function isHyperFramesComposition(input: string | Uint8Array): boolean {
  try {
    return compositionFiles(input) !== null
  } catch {
    return false
  }
}

/**
 * The composition's page and its other files by path (relative to the page), or null when
 * `input` holds no `[data-composition-id]` root
 */
export function compositionFiles(
  input: string | Uint8Array,
): { html: string; files: Map<string, Uint8Array> } | null {
  if (typeof input === 'string') return ROOT.test(input) ? { html: input, files: new Map() } : null
  if (!isZip(input)) {
    const html = strFromU8(input)
    return ROOT.test(html) ? { html, files: new Map() } : null
  }
  // what the entries may declare (fflate allocates it): media included, far past a real one
  const all = unzipCapped(input, {
    entry: 256 * 1024 * 1024,
    total: 512 * 1024 * 1024,
    count: 2000,
  })
  const index = zipIndex(all)
  if (!index) return null
  const html = strFromU8(all[index]!)
  if (!ROOT.test(html)) return null
  const dir = index.includes('/') ? index.slice(0, index.lastIndexOf('/') + 1) : ''
  const files = new Map<string, Uint8Array>()
  for (const [name, bytes] of Object.entries(all))
    if (name !== index && name.startsWith(dir) && !name.endsWith('/'))
      files.set(name.slice(dir.length), bytes)
  return { html, files }
}

// ── CSS motion

/** a length in px: `px`, unitless 0, `%` of `basis`, `em`/`rem` of 16 px; null otherwise */
function px(v: string, basis: number): number | null {
  const m = /^\s*(-?\d*\.?\d+(?:e-?\d+)?)(px|%|em|rem)?\s*$/i.exec(v)
  if (!m) return null
  const n = Number(m[1])
  const unit = (m[2] ?? '').toLowerCase()
  if (unit === 'px' || (unit === '' && n === 0)) return n
  if (unit === '%') return (n / 100) * basis
  if (unit === 'em' || unit === 'rem') return n * 16
  return null
}

/** an angle in degrees: `deg`, `rad`, `turn`, `grad`, unitless 0 */
function deg(v: string): number | null {
  const m = /^\s*(-?\d*\.?\d+)(deg|rad|turn|grad)?\s*$/i.exec(v)
  if (!m) return null
  const n = Number(m[1])
  switch ((m[2] ?? '').toLowerCase()) {
    case 'deg':
      return n
    case 'rad':
      return (n * 180) / Math.PI
    case 'turn':
      return n * 360
    case 'grad':
      return n * 0.9
    default:
      return n === 0 ? 0 : null
  }
}

type Move = Partial<Pick<Keyframe, 'x' | 'y' | 'scale' | 'rotate' | 'skewX' | 'skewY'>>

/**
 * A CSS `transform` as a move, a scale, a turn and a skew (in the order CSS writes them, which
 * keyframes of these keep only when translate comes first and skew last, where the player
 * draws it); null when it holds a function the keyframes effect cannot play (3-D turns,
 * matrix, a non-uniform scale, a skew before another function or a skew pair)
 */
export function parseTransform(text: string, box: { width: number; height: number }): Move | null {
  const out: Move = {}
  if (/^\s*none\s*$/i.test(text)) return out
  const re = /([a-z0-9]+)\(([^)]*)\)/gi
  let m: RegExpExecArray | null
  let seen = ''
  while ((m = re.exec(text))) {
    seen += m[0]
    const fn = m[1]!.toLowerCase()
    const args = m[2]!.split(/\s*,\s*|\s+/).filter(Boolean)
    const len = (i: number, basis: number) => (args[i] === undefined ? 0 : px(args[i]!, basis))
    const skewed = out.skewX !== undefined || out.skewY !== undefined
    if (skewed && !fn.startsWith('skew')) return null
    if (fn === 'skew' || fn === 'skewx' || fn === 'skewy') {
      const a = deg(args[0] ?? '')
      const b = fn === 'skew' && args[1] !== undefined ? deg(args[1]) : 0
      if (a === null || b === null) return null
      const [x, y] = fn === 'skewy' ? [0, a] : [a, b]
      // skewX(a) then skewY(b) is a single skew only when one of them is 0
      if (skewed && (fn === 'skew' || ((out.skewX || out.skewY) && (x || y)))) return null
      if (fn !== 'skewy') out.skewX = (out.skewX ?? 0) + x
      if (fn !== 'skewx') out.skewY = (out.skewY ?? 0) + y
    } else if (fn === 'translate' || fn === 'translate3d') {
      const x = len(0, box.width)
      const y = len(1, box.height)
      if (x === null || y === null || (fn === 'translate3d' && len(2, 0))) return null
      out.x = (out.x ?? 0) + x
      out.y = (out.y ?? 0) + y
    } else if (fn === 'translatex' || fn === 'translatey') {
      const v = len(0, fn === 'translatex' ? box.width : box.height)
      if (v === null) return null
      if (fn === 'translatex') out.x = (out.x ?? 0) + v
      else out.y = (out.y ?? 0) + v
    } else if (fn === 'scale' || fn === 'scale3d') {
      const a = Number(args[0])
      const b = args[1] === undefined ? a : Number(args[1])
      if (!Number.isFinite(a) || Math.abs(a - b) > 1e-6) return null
      out.scale = (out.scale ?? 1) * a
    } else if (fn === 'rotate' || fn === 'rotatez') {
      const a = deg(args[0] ?? '')
      if (a === null) return null
      out.rotate = (out.rotate ?? 0) + a
    } else return null
  }
  // anything left over is not a function list
  if (text.replace(/\s+/g, '') !== seen.replace(/\s+/g, '')) return null
  return out
}

/** a keyframe of a `@keyframes` rule: its offset (0–1), declarations and own timing function */
export interface CssKeyframe {
  offset: number
  style: Record<string, string>
}

/** properties of a keyframe the import reads; others are reported */
const MOTION_PROPS = new Set([
  'opacity',
  'transform',
  'translate',
  'scale',
  'rotate',
  'filter',
  'clip-path',
  'animation-timing-function',
])

type Grade = Partial<Pick<Keyframe, 'blur' | 'brightness' | 'saturate'>>
type Clip = Partial<Pick<Keyframe, 'inset' | 'round'>>

/** the fields a `clip-path` value may set, at rest */
const CLIP_REST = { inset: [0, 0, 0, 0], round: 0 }

/** a number or a % as a factor; an empty argument is 1 */
const factor = (v: string): number | null => {
  const m = /^(\d*\.?\d+)(%)?$/.exec(v.trim() || '1')
  return m ? Number(m[1]) / (m[2] ? 100 : 1) : null
}

/**
 * A `filter` of `blur()`, `brightness()` and `saturate()`, each at most once (blur, a
 * multiply and a colour matrix: the player's order gives the same picture); null for
 * anything else
 */
function gradeOf(value: string): Grade | null {
  if (/^\s*none\s*$/i.test(value)) return {}
  const out: Grade = {}
  const re = /([a-z-]+)\(([^)]*)\)/gi
  let m: RegExpExecArray | null
  let seen = ''
  while ((m = re.exec(value))) {
    seen += m[0]
    const fn = m[1]!.toLowerCase()
    if (fn !== 'blur' && fn !== 'brightness' && fn !== 'saturate') return null
    if (out[fn] !== undefined) return null
    const n = fn === 'blur' ? px(m[2]!.trim() || '0', 0) : factor(m[2]!)
    if (n === null || n < 0) return null
    out[fn] = n
  }
  if (!seen || value.replace(/\s+/g, '') !== seen.replace(/\s+/g, '')) return null
  return out
}

/**
 * A `clip-path` `inset()` as % of the box per side, and its one px radius; null for
 * anything else
 */
function clipOf(value: string, box: { width: number; height: number }): Clip | null {
  if (/^\s*none\s*$/i.test(value)) return {}
  const m = /^\s*inset\(([^)]*)\)\s*$/i.exec(value)
  const all = m?.[1]!.trim().split(/\s+/)
  if (!all) return null
  const at = all.indexOf('round')
  const args = at < 0 ? all : all.slice(0, at)
  const radius = at < 0 ? [] : all.slice(at + 1)
  if (!args.length || args.length > 4 || radius.length > (at < 0 ? 0 : 1)) return null
  let round: number | undefined
  if (at >= 0) {
    const r = /%/.test(radius[0] ?? '%') ? null : px(radius[0]!, 0)
    if (r === null || r < 0) return null
    round = r
  }
  const [t, r = t, b = t, l = r] = args as [string, ...string[]]
  const out: number[] = []
  for (const [v, basis] of [
    [t, box.height],
    [r, box.width],
    [b, box.height],
    [l, box.width],
  ] as const) {
    const n = px(v!, basis)
    if (n === null || basis <= 0) return null
    out.push(Math.round((n / basis) * 1e5) / 1e3)
  }
  return { inset: out as Keyframe['inset'], ...(round !== undefined ? { round } : {}) }
}

/**
 * The keyframes that hold a transform, filter or clip value get the fields another keyframe's
 * names and theirs leaves out at rest, as CSS reads a value that leaves them out; a field the
 * keyframe has already (its transform's, or its own `translate`, `scale` or `rotate`) stays
 */
function fillRest(parts: Map<Keyframe, Record<string, unknown>>, rest: Record<string, unknown>) {
  const named = new Set([...parts.values()].flatMap((p) => Object.keys(p)))
  for (const [k, p] of parts)
    for (const key of named) {
      if (k[key as keyof Keyframe] !== undefined) continue
      const v = p[key] ?? rest[key]
      Object.assign(k, { [key]: Array.isArray(v) ? [...v] : v })
    }
}

/**
 * A `@keyframes` rule as the keyframes effect's keyframes, with the properties it moves
 * that the effect cannot play
 */
export function cssKeyframes(
  frames: readonly CssKeyframe[],
  box: { width: number; height: number },
): { list: Keyframe[]; unsupported: string[] } {
  const unsupported = new Set<string>()
  const list: Keyframe[] = []
  const moves = new Map<Keyframe, Move>()
  const grades = new Map<Keyframe, Grade>()
  const clips = new Map<Keyframe, Clip>()
  for (const f of [...frames].sort((a, b) => a.offset - b.offset)) {
    const k: Keyframe = { offset: f.offset }
    for (const [prop, value] of Object.entries(f.style)) {
      if (!MOTION_PROPS.has(prop)) {
        unsupported.add(prop)
        continue
      }
      if (prop === 'opacity') {
        const n = Number(value)
        if (Number.isFinite(n)) k.opacity = Math.min(1, Math.max(0, n))
      } else if (prop === 'transform') {
        const move = parseTransform(value, box)
        if (move) moves.set(Object.assign(k, move), move)
        else unsupported.add('transform')
      } else if (prop === 'translate') {
        const [x = '0', y = '0'] = value.trim().split(/\s+/)
        const a = px(x, box.width)
        const b = px(y, box.height)
        if (a === null || b === null) unsupported.add(prop)
        else Object.assign(k, { x: a, y: b })
      } else if (prop === 'scale') {
        const [a, b = a] = value.trim().split(/\s+/).map(Number)
        if (value.trim() === 'none') k.scale = 1
        else if (a !== undefined && Number.isFinite(a) && a === b) k.scale = a
        else unsupported.add(prop)
      } else if (prop === 'rotate') {
        const a = value.trim() === 'none' ? 0 : deg(value)
        if (a === null) unsupported.add(prop)
        else k.rotate = a
      } else if (prop === 'filter') {
        const grade = gradeOf(value)
        if (grade) grades.set(k, grade)
        else unsupported.add(prop)
      } else if (prop === 'clip-path') {
        const clip = clipOf(value, box)
        if (clip) clips.set(k, clip)
        else unsupported.add(prop)
      } else if (prop === 'animation-timing-function') k.ease = value.trim()
    }
    list.push(k)
  }
  fillRest(moves, KEYFRAME_REST)
  fillRest(grades, KEYFRAME_REST)
  fillRest(clips, CLIP_REST)
  return { list, unsupported: [...unsupported] }
}

/** a CSS animation as an element's computed style gives it */
export interface CssAnimation {
  name: string
  /** ms */
  duration: number
  delay: number
  /** a number, or Infinity */
  iterations: number
  direction: 'normal' | 'reverse' | 'alternate' | 'alternate-reverse'
  easing: string
}

/**
 * The keyframes of `iterations` runs of an animation in one list over its whole length
 * (directions applied); an endless one runs as many whole times as fit in `room` ms. At
 * most 64 keyframes: further runs are left out (`cut`).
 */
export function unrollAnimation(
  list: readonly Keyframe[],
  a: Pick<CssAnimation, 'duration' | 'iterations' | 'direction' | 'easing'>,
  room: number,
): { list: Keyframe[]; duration: number; cut: boolean } {
  const fits = Math.max(1, Math.floor(room / Math.max(1, a.duration)))
  let runs = Number.isFinite(a.iterations) ? Math.max(1, Math.ceil(a.iterations)) : fits
  let cut = !Number.isFinite(a.iterations) && room === Infinity
  const per = Math.max(1, list.length)
  if (runs * per > MAX_KEYFRAMES) {
    runs = Math.max(1, Math.floor(MAX_KEYFRAMES / per))
    cut = true
  }
  const out: Keyframe[] = []
  for (let r = 0; r < runs; r++) {
    const back =
      a.direction === 'reverse' ||
      (a.direction === 'alternate' && r % 2 === 1) ||
      (a.direction === 'alternate-reverse' && r % 2 === 0)
    const run = back
      ? [...list].reverse().map((k) => ({ ...k, offset: 1 - k.offset }))
      : list.map((k) => ({ ...k }))
    for (const k of run) {
      k.ease ??= a.easing
      out.push({ ...k, offset: (r + k.offset) / runs })
    }
  }
  return { list: out, duration: a.duration * runs, cut }
}

// ── the measured composition

/** what the import could not bring, for the report */
export type ImportNote =
  | { kind: 'script'; gsap: boolean }
  | { kind: 'lottie'; name: string }
  | { kind: 'unsupported'; name: string; what: string }
  | { kind: 'canvas'; name: string }
  | { kind: 'remote'; count: number }
  | { kind: 'cut'; name: string }

export interface MeasuredNode {
  kind: 'text' | 'image' | 'video' | 'audio' | 'box'
  /** its `id` or `data-name`; absent, the element has no name and is shown by its content */
  name?: string
  box: { x: number; y: number; width: number; height: number; rotation: number }
  /** its clip's window on the composition's clock (absent: the whole composition) */
  time?: ClipTime
  text?: string
  font?: {
    family: string
    size: number
    weight: number
    italic: boolean
    color: string
    align: 'left' | 'center' | 'right' | 'justify'
    lineHeight: number
    letterSpacing: number
  }
  /** a box's fill and outline */
  fill?: string
  stroke?: { color: string; width: number }
  opacity?: number
  /** a picture's or clip's bytes as a data URL */
  src?: string
  mime?: string
  media?: {
    volume?: number
    mediaStart?: number
    fadeIn?: number
    fadeOut?: number
    sound: boolean
    loop?: boolean
    /** `data-playback-rate`; a video's `muted` (docs/spec/video.md, 11) */
    rate?: number
    muted?: boolean
  }
  animations: CssAnimation[]
}

export interface MeasuredComposition {
  width: number
  height: number
  /** ms; absent: worked out from the clips */
  duration?: number
  name: string
  nodes: MeasuredNode[]
  keyframes: Record<string, CssKeyframe[]>
  notes: ImportNote[]
}

const LANE_MUSIC: AudioClip['track'] = 'music'

/**
 * A measured composition as a video document of one scene: text, pictures, clips and
 * boxes in paint order, each clip's time as the element's time, its CSS animations as
 * keyframes effects started where the composition starts them
 */
export function compositionDocument(m: MeasuredComposition): {
  doc: ArtboardDocument
  notes: ImportNote[]
} {
  const notes = [...m.notes]
  const ends = m.nodes.map((n) =>
    n.time?.duration !== undefined ? n.time.start + n.time.duration : 0,
  )
  const length = clampSceneLength(Math.min(VIDEO_MAX, m.duration ?? Math.max(0, ...ends)))
  const page = createPage('#000000')
  const audio: AudioClip[] = []
  /** each animation's chain time: the steps are ordered and delayed from it below */
  const steps: { a: ElementAnimation; at: number }[] = []
  for (const n of m.nodes) {
    const time = n.time
      ? clampTime(
          {
            start: n.time.start,
            ...(n.time.duration !== undefined ? { end: n.time.start + n.time.duration } : {}),
          },
          length,
        )
      : undefined
    // a sound played faster or slower is an audio element, which keeps its rate (video.md, 11)
    const rated = n.media?.rate !== undefined && n.media.rate !== 1
    if (n.kind === 'audio' && !rated) {
      if (!n.src || audio.length >= CLIPS_GUARD) continue
      const start = n.time?.start ?? 0
      const duration = Math.max(100, (n.time?.duration ?? length - start) || 100)
      audio.push({
        id: uid(),
        track: LANE_MUSIC,
        src: n.src,
        name: n.name ?? 'Audio',
        start,
        duration,
        ...(n.media?.mediaStart ? { offset: n.media.mediaStart } : {}),
        ...(n.media?.volume !== undefined && n.media.volume !== 1
          ? { volume: Math.min(1, Math.max(0, n.media.volume)) }
          : {}),
        ...(n.media?.fadeIn ? { fadeIn: n.media.fadeIn } : {}),
        ...(n.media?.fadeOut ? { fadeOut: n.media.fadeOut } : {}),
      })
      continue
    }
    const box = {
      x: Math.round(n.box.x),
      y: Math.round(n.box.y),
      width: Math.max(1, Math.round(n.box.width)),
      height: Math.max(1, Math.round(n.box.height)),
      rotation: Math.round(n.box.rotation * 100) / 100,
    }
    const named = n.name ? { name: n.name } : {}
    let el: CanvasElement
    if (n.kind === 'text' && n.text !== undefined && n.font)
      el = createText({
        ...box,
        ...named,
        text: n.text,
        fontFamily: n.font.family,
        fontSize: n.font.size,
        fontWeight: n.font.weight,
        italic: n.font.italic,
        color: n.font.color,
        align: n.font.align,
        lineHeight: n.font.lineHeight,
        letterSpacing: n.font.letterSpacing,
      })
    else if (n.kind === 'image' && n.src) el = createImage({ ...box, ...named, src: n.src })
    else if ((n.kind === 'video' || n.kind === 'audio') && n.src) {
      const audible = n.kind === 'audio'
      const clip = sanitizeMediaClip({
        offset: n.media?.mediaStart,
        rate: n.media?.rate,
        muted: n.media?.muted || undefined,
        fadeIn: n.media?.fadeIn,
        fadeOut: n.media?.fadeOut,
      })
      el = {
        ...createMedia({
          kind: n.kind,
          src: n.src,
          mimeType: n.mime ?? (audible ? 'audio/mpeg' : 'video/mp4'),
          ...box,
          ...(audible ? { width: 128, height: 128 } : {}),
          ...named,
        }),
        rotation: box.rotation,
        ...(n.media?.loop ? { loop: true } : {}),
        ...(n.media?.volume !== undefined && n.media.volume < 1
          ? { volume: Math.max(0, n.media.volume) }
          : {}),
        ...(clip ? { clip } : {}),
      }
    } else if (n.kind === 'box' && (n.fill || n.stroke))
      el = createShape({
        ...box,
        ...named,
        fill: n.fill ?? 'transparent',
        ...(n.stroke
          ? { stroke: n.stroke.color, strokeWidth: n.stroke.width }
          : { strokeWidth: 0 }),
      })
    else continue
    if (n.opacity !== undefined && n.opacity < 1) el.opacity = Math.max(0, n.opacity)
    if (time) el.time = time
    const animations: ElementAnimation[] = []
    for (const a of n.animations) {
      const frames = m.keyframes[a.name]
      if (!frames?.length) continue
      const { list, unsupported } = cssKeyframes(frames, box)
      for (const what of unsupported)
        notes.push({ kind: 'unsupported', name: n.name ?? n.kind, what })
      if (!list.some((k) => Object.keys(k).length > 1)) continue
      const clipStart = n.time?.start ?? 0
      const room = (n.time?.duration ?? length - clipStart) - Math.max(0, a.delay)
      const run = unrollAnimation(list, a, room)
      if (run.cut) notes.push({ kind: 'cut', name: n.name ?? n.kind })
      const anim: ElementAnimation = {
        effect: 'keyframes',
        duration: Math.max(1, Math.round(run.duration)),
        delay: 0,
        trigger: 'auto',
        order: 0,
        params: { kf: keyframesParam(run.list) },
      }
      animations.push(anim)
      // on the element's own clock: its steps count from its time's start (video.md, 1)
      const at = clipStart + a.delay - (el.time?.start ?? 0)
      if (a.delay < 0)
        notes.push({ kind: 'unsupported', name: n.name ?? n.kind, what: 'animation-delay' })
      steps.push({ a: anim, at: Math.max(0, Math.round(at)) })
    }
    if (animations.length) {
      el.animation = animations[0]
      if (animations.length > 1) el.animations = animations.slice(1)
    }
    page.elements.push(el)
  }
  // one automatic chain: each step after the one before by the difference of their starts
  steps.sort((p, q) => p.at - q.at)
  let before = 0
  steps.forEach((s, i) => {
    s.a.order = i + 1
    s.a.delay = s.at - before
    before = s.at
  })
  page.advanceAfter = length
  const doc: ArtboardDocument = {
    ...createDocument({ width: Math.round(m.width), height: Math.round(m.height), name: m.name }),
    kind: 'video',
    pages: [page],
    ...(audio.length ? { audio } : {}),
  }
  return { doc, notes }
}

/**
 * `doc` with an imported composition's scene added after page `after` (one change): its
 * elements fitted to the document's size, its audio clips moved to the scene's start on
 * the video's clock (the first 10,000 clips in all: CLIPS_GUARD)
 */
export function withImportedScene(
  doc: ArtboardDocument,
  imported: ArtboardDocument,
  after: number,
): ArtboardDocument {
  const scene = structuredClone(imported.pages[0]!)
  const k = Math.min(doc.width / imported.width, doc.height / imported.height)
  if (Math.abs(k - 1) > 1e-6) {
    const dx = (doc.width - imported.width * k) / 2
    const dy = (doc.height - imported.height * k) / 2
    for (const el of scene.elements) {
      el.x = Math.round(el.x * k + dx)
      el.y = Math.round(el.y * k + dy)
      el.width = Math.max(1, Math.round(el.width * k))
      el.height = Math.max(1, Math.round(el.height * k))
      if (el.type === 'text') el.fontSize = Math.max(1, Math.round(el.fontSize * k * 10) / 10)
    }
  }
  const at = Math.min(Math.max(-1, after), doc.pages.length - 1) + 1
  const start = doc.pages.slice(0, at).reduce((sum, p) => sum + sceneLength(p), 0)
  const clips = (imported.audio ?? []).map((c) => ({ ...c, id: uid(), start: c.start + start }))
  const audio = [...(doc.audio ?? []), ...clips].slice(0, CLIPS_GUARD)
  return {
    ...doc,
    pages: [...doc.pages.slice(0, at), scene, ...doc.pages.slice(at)],
    ...(audio.length ? { audio } : {}),
  }
}
