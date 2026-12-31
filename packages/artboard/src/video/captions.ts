// SPDX-License-Identifier: Apache-2.0
// A video's captions (docs/spec/video.md, 10): the cues on the video's clock, kept sorted
// and never overlapping; the producers the timeline, the AI and the file reader change
// them with; the caption at a time; and one layout of a cue for a frame size, which the
// preview stage, the video export and the HyperFrames export all draw. Pure: no DOM.
import { estimateMeasurer, type LineMeasurer } from '../keep/fit'
import { fontStack } from '@gladoffice/fonts/fallback'
import type {
  ArtboardDocument,
  CaptionCue,
  Captions,
  CaptionStyle,
  TextElement,
  TextParagraph,
} from '../types'
import type { CaptionWord } from '../types-video'
import { readChars, shiftWords, wordsRead } from './caption-words'
import { createText } from '../utils/factory'
import { uid } from '../utils/id'
import {
  CUE_MIN,
  MAX_CUES,
  VIDEO_MAX,
  cueText,
  fitCues,
  sanitizeCaptionStyle,
  type CueInput,
} from './model'

export {
  CAPTION_BACKGROUNDS,
  CAPTION_POSITIONS,
  CAPTION_SIZE_MAX,
  CAPTION_SIZE_MIN,
  CUE_MIN,
  CUE_TEXT_MAX,
  MAX_CUES,
  fitCues,
  sanitizeCaptions,
  type CueInput,
} from './model'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** ms a cue added on the timeline lasts (cut at the next cue) */
export const CUE_DEFAULT = 2000
const CAPTION_SIZE_DEFAULT = 0.05
/** the font a document without a theme captions in (the editor's default text face) */
const CAPTION_FONT_DEFAULT = 'Inter'
/** the safe margin from the frame's edge, as a share of the frame */
const CAPTION_MARGIN = 0.05
/** the plate behind the text: dark and translucent (document content, both themes alike) */
const CAPTION_PLATE = 'rgba(0, 0, 0, 0.62)'
const CAPTION_OUTLINE = '#000000'
const CAPTION_WEIGHT = 600
const CAPTION_LINE_HEIGHT = 1.25

/** why a cue cannot be added: one too many, past the video's end, no room before the next cue */
export type CueRefusal = 'too-many' | 'past-end' | 'no-room'

// ── the producers: each takes the document and gives it back changed (itself when nothing changes)

/** `doc` with `captions` (no `captions` field when it holds no cue and no style) */
function withCaptions<D extends ArtboardDocument>(doc: D, captions: Captions): D {
  const { captions: _c, ...rest } = doc
  if (!captions.cues.length && !captions.style) return rest as D
  return { ...rest, captions } as D
}

const cuesOf = (doc: Pick<ArtboardDocument, 'captions'>): CaptionCue[] => doc.captions?.cues ?? []

/**
 * Where a new cue at `at` goes (ms): inside a cue it starts at that cue's end; it lasts `ms`
 * and is cut at the next cue. A refusal when the video holds 2000 cues, `at` is past the
 * 30-minute end, or less than 200 ms is free there. `onward` (the timeline's `+`): instead of
 * that last refusal, the first later gap of at least 200 ms.
 */
export function cueSlot(
  doc: Pick<ArtboardDocument, 'captions'>,
  at: number,
  ms = CUE_DEFAULT,
  onward = false,
): { start: number; end: number } | CueRefusal {
  const cues = cuesOf(doc)
  if (cues.length >= MAX_CUES) return 'too-many'
  let start = Math.round(Math.max(0, at))
  const inside = cues.find((c) => c.start <= start && start < c.end)
  if (inside) start = inside.end
  // the cues are sorted and never overlap: walk past each that leaves under 200 ms
  if (onward)
    for (const c of cues)
      if (c.end > start && c.start - start < CUE_MIN) start = Math.max(start, c.end)
  if (start > VIDEO_MAX - CUE_MIN) return 'past-end'
  const next = cues.find((c) => c.start >= start)
  const end = Math.min(start + Math.max(CUE_MIN, ms), next?.start ?? VIDEO_MAX, VIDEO_MAX)
  return end - start >= CUE_MIN ? { start, end } : 'no-room'
}

/**
 * `doc` with a cue added at `at` (cueSlot) and the new cue's id, or why it cannot be added.
 */
export function addCue<D extends ArtboardDocument>(
  doc: D,
  at: number,
  text = '',
  ms = CUE_DEFAULT,
  id = uid(),
  words?: CaptionWord[],
): { doc: D; id: string } | { refusal: CueRefusal } {
  const slot = cueSlot(doc, at, ms)
  if (typeof slot === 'string') return { refusal: slot }
  const cues = fitCues([...cuesOf(doc), { id, ...slot, text, ...(words ? { words } : {}) }])
  return { doc: withCaptions(doc, { ...doc.captions, cues }), id }
}

/**
 * `doc` with the cue `id` changed: a move keeps its length, a trim its other edge; either
 * stops at its neighbours (never over another cue), at least 200 ms. `doc` itself when
 * there is no such cue.
 */
export function setCue<D extends ArtboardDocument>(
  doc: D,
  id: string,
  patch: Partial<Pick<CaptionCue, 'start' | 'end' | 'text'>> & { words?: CaptionWord[] | null },
): D {
  const cues = cuesOf(doc)
  const i = cues.findIndex((c) => c.id === id)
  if (i < 0) return doc
  const cue = cues[i]!
  const lo = cues[i - 1]?.end ?? 0
  const hi = Math.min(cues[i + 1]?.start ?? VIDEO_MAX, VIDEO_MAX)
  let { start, end } = cue
  const moving = patch.start !== undefined && patch.end !== undefined
  if (moving && finite(patch.start) && finite(patch.end)) {
    const length = Math.max(CUE_MIN, Math.min(hi - lo, patch.end - patch.start))
    start = Math.min(Math.max(lo, patch.start), hi - length)
    end = start + length
  } else {
    if (finite(patch.start)) start = Math.min(Math.max(lo, patch.start), end - CUE_MIN)
    if (finite(patch.end)) end = Math.max(Math.min(hi, patch.end), start + CUE_MIN)
  }
  const next = cues.slice()
  const { words: _w, ...kept } = cue
  // the words: given ones as they are; a moved cue's moved with it; a new text drops them
  const words =
    patch.words !== undefined
      ? patch.words
      : patch.text !== undefined && cueText(patch.text) !== cue.text
        ? null
        : cue.words && moving
          ? shiftWords(cue.words, Math.round(start) - cue.start)
          : cue.words
  next[i] = {
    ...kept,
    start: Math.round(start),
    end: Math.round(end),
    ...(patch.text !== undefined ? { text: cueText(patch.text) } : {}),
    ...(words ? { words } : {}),
  }
  return withCaptions(doc, { ...doc.captions, cues: fitCues(next) })
}

/** `doc` without the cue `id`; itself when there is none */
export function removeCue<D extends ArtboardDocument>(doc: D, id: string): D {
  const cues = cuesOf(doc)
  if (!cues.some((c) => c.id === id)) return doc
  return withCaptions(doc, { ...doc.captions, cues: cues.filter((c) => c.id !== id) })
}

/**
 * `doc` with every cue replaced by `cues` (fitted; new ids where they have none), or with
 * `within` (ms) those that show between its times
 */
export function replaceCues<D extends ArtboardDocument>(
  doc: D,
  cues: readonly CueInput[],
  within?: { start: number; end: number },
): D {
  const kept = within
    ? cuesOf(doc).filter((c) => c.start >= within.end || c.end <= within.start)
    : []
  return withCaptions(doc, { ...doc.captions, cues: fitCues([...kept, ...cues]) })
}

/** `doc` with its caption style changed; a field set to undefined goes back to its default */
export function setCaptionStyle<D extends ArtboardDocument>(
  doc: D,
  patch: Partial<CaptionStyle>,
): D {
  const merged: Record<string, unknown> = { ...doc.captions?.style, ...patch }
  for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k]
  const style = sanitizeCaptionStyle(merged)
  const { style: _s, ...rest } = doc.captions ?? { cues: [] }
  return withCaptions(doc, style ? { ...rest, style } : rest)
}

/** `doc` without captions (no cues and no style) */
export function clearCaptions<D extends ArtboardDocument>(doc: D): D {
  return withCaptions(doc, { cues: [] })
}

// ── reading them

/** the cue shown `t` ms into the video (one with text), or null */
export function captionAt(doc: Pick<ArtboardDocument, 'captions'>, t: number): CaptionCue | null {
  const cues = cuesOf(doc)
  let lo = 0
  let hi = cues.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const c = cues[mid]!
    if (t < c.start) hi = mid - 1
    else if (t >= c.end) lo = mid + 1
    else return c.text.trim() ? c : null
  }
  return null
}

/** a caption style with its defaults filled in (the karaoke colours stay optional) */
export type FullCaptionStyle = Required<Omit<CaptionStyle, 'readColor' | 'unreadColor'>> &
  Pick<CaptionStyle, 'readColor' | 'unreadColor'>

/** the style with its defaults filled in */
export function captionStyle(doc: Pick<ArtboardDocument, 'captions' | 'theme'>): FullCaptionStyle {
  const s = doc.captions?.style ?? {}
  return {
    font: s.font ?? doc.theme?.fonts.minor ?? CAPTION_FONT_DEFAULT,
    size: s.size ?? CAPTION_SIZE_DEFAULT,
    color: s.color ?? '#FFFFFF',
    background: s.background ?? 'plate',
    position: s.position ?? 'bottom',
    ...(s.readColor ? { readColor: s.readColor } : {}),
    ...(s.unreadColor ? { unreadColor: s.unreadColor } : {}),
  }
}

/** the caption's lines as paragraphs of read and unread runs: `read` non-space characters lit */
function karaokeParagraphs(
  lines: readonly string[],
  read: number,
  colors: { read: string; unread: string },
): TextParagraph[] {
  let left = read
  return lines.map((line) => {
    const chars = [...line]
    let cut = 0
    while (cut < chars.length && left > 0) {
      if (!/\s/u.test(chars[cut]!)) left--
      cut++
    }
    const lit = chars.slice(0, cut).join('')
    const rest = chars.slice(cut).join('')
    return {
      runs: [
        ...(lit ? [{ text: lit, color: colors.read }] : []),
        ...(rest || !lit ? [{ text: rest, color: colors.unread }] : []),
      ],
    }
  })
}

/** a cue laid out on a frame (frame px) */
interface CaptionBox {
  /** the plate: centred, within the safe margin */
  x: number
  y: number
  width: number
  height: number
  fontSize: number
  lineHeight: number
  /** the plate's padding round the text */
  padX: number
  padY: number
  /** the text's lines as wrapped */
  lines: string[]
}

/** the CSS font a caption draws with at `size` px */
const captionFont = (family: string, size: number): string =>
  `${CAPTION_WEIGHT} ${size}px ${fontStack(family)}`

/** a paragraph wrapped greedily to `max` px: at spaces, else between characters */
function wrap(text: string, max: number, width: (s: string) => number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/(?<=\s)/u)) {
    if (line && width((line + word).trimEnd()) > max) {
      lines.push(line.trimEnd())
      line = ''
    }
    line += word
    // a word wider than the line: broken between its characters
    while (width(line.trimEnd()) > max) {
      const chars = [...line]
      let n = 1
      while (n < chars.length && width(chars.slice(0, n + 1).join('')) <= max) n++
      lines.push(chars.slice(0, n).join(''))
      line = chars.slice(n).join('')
    }
  }
  lines.push(line.trimEnd())
  return lines
}

/**
 * A cue's text laid out on a `frame` (docs/spec/video.md, 10): its size a share of the
 * short side, wrapped with `measurer` (Pretext in the browser) to at most 90 % of the
 * width, centred, 5 % from the bottom (or top) edge, the plate round it.
 */
export function captionBox(
  text: string,
  frame: { width: number; height: number },
  style: FullCaptionStyle,
  measurer: LineMeasurer = estimateMeasurer,
): CaptionBox {
  const fontSize = Math.max(1, Math.round(style.size * Math.min(frame.width, frame.height)))
  const font = captionFont(style.font, fontSize)
  const measure = measurer.width ?? estimateMeasurer.width!
  const width = (s: string) => measure([{ text: s, font, letterSpacing: 0 }])
  const padX = Math.round(fontSize * 0.4)
  const padY = Math.round(fontSize * 0.15)
  const margin = Math.round(CAPTION_MARGIN * frame.height)
  const maxPlate = Math.floor(frame.width * (1 - 2 * CAPTION_MARGIN))
  const max = Math.max(1, maxPlate - 2 * padX)
  const lines = cueText(text)
    .split('\n')
    .flatMap((p) => wrap(p, max, width))
  const widest = Math.max(0, ...lines.map(width))
  const plateWidth = Math.min(maxPlate, Math.ceil(widest) + 2 * padX)
  const height = Math.ceil(lines.length * fontSize * CAPTION_LINE_HEIGHT) + 2 * padY
  return {
    x: Math.round((frame.width - plateWidth) / 2),
    y: style.position === 'top' ? margin : frame.height - margin - height,
    width: plateWidth,
    height,
    fontSize,
    lineHeight: CAPTION_LINE_HEIGHT,
    padX,
    padY,
    lines,
  }
}

/**
 * The text element a caption draws as (the canvas renderer's own text, so the preview and
 * the exports draw it with the same fonts): the plate as its box colour, its lines broken
 * where `captionBox` broke them and never again (`wrap: false`: a browser whose text runs a
 * little wider, as HyperFrames' does, would wrap a line that just fits); the box runs to the
 * safe margin on the far side and holds the text against its near edge.
 */
export function captionElement(
  box: CaptionBox,
  frame: { width: number; height: number },
  style: FullCaptionStyle,
  read?: number,
): TextElement & { strokeBehind?: boolean } {
  const margin = Math.round(CAPTION_MARGIN * frame.height)
  // one px each side for the browser's own rounding of the measured lines
  const x = box.x - 1
  // a word-timed cue in a style with karaoke colours: spoken words lit (video.md, 10)
  const karaoke =
    read !== undefined && (style.readColor || style.unreadColor)
      ? karaokeParagraphs(box.lines, read, {
          read: style.readColor ?? style.color,
          unread: style.unreadColor ?? style.color,
        })
      : null
  const text = createText({
    ...(karaoke ? { paragraphs: karaoke } : {}),
    id: 'caption',
    name: 'Caption',
    x,
    y: margin,
    width: box.width + 2,
    height: frame.height - 2 * margin,
    text: box.lines.join('\n'),
    wrap: false,
    fontFamily: style.font,
    fontSize: box.fontSize,
    fontWeight: CAPTION_WEIGHT,
    align: 'center',
    lineHeight: box.lineHeight,
    color: style.color,
    autoHeight: false,
    verticalAlign: style.position === 'top' ? 'top' : 'bottom',
    insets: { l: box.padX + 1, r: box.padX + 1, t: box.padY, b: box.padY },
    ...(style.background === 'plate' ? { backgroundColor: CAPTION_PLATE } : {}),
    ...(style.background === 'outline'
      ? {
          strokeColor: CAPTION_OUTLINE,
          strokeWidth: Math.max(1, Math.round(box.fontSize / 14)),
        }
      : {}),
  })
  return { ...text, strokeBehind: style.background === 'outline' }
}

/**
 * the caption to draw `t` ms into the video on a `frame`, or null when none shows; a
 * word-timed cue lit to its words spoken at `t` unless `words` is false (the HyperFrames and
 * Remotion exports draw each cue whole)
 */
export function captionLayout(
  doc: Pick<ArtboardDocument, 'captions' | 'theme'>,
  t: number,
  frame: { width: number; height: number },
  measurer?: LineMeasurer,
  words = true,
): { cue: CaptionCue; box: CaptionBox; element: TextElement } | null {
  const cue = captionAt(doc, t)
  if (!cue) return null
  const style = captionStyle(doc)
  const box = captionBox(cue.text, frame, style, measurer)
  const read = words && cue.words?.length ? readChars(cue, wordsRead(cue, t)) : undefined
  return { cue, box, element: captionElement(box, frame, style, read) }
}
