// SPDX-License-Identifier: Apache-2.0
// A video's captions (docs/spec/video.md, 10): the cues on the video's clock, kept sorted
// and never overlapping; the producers the timeline, the AI and the file reader change
// them with; the caption at a time; and one layout of a cue for a frame size, which the
// preview stage, the video export and the HyperFrames export all draw. Pure: no DOM.
import { estimateMeasurer, type LineMeasurer } from '../keep/fit'
import { fontStack } from '@gladoffice/fonts/fallback'
import { isFontFamilyName, isPlainColor } from '../text/runs'
import type {
  ArtboardDocument,
  CaptionCue,
  Captions,
  CaptionStyle,
  TextElement,
} from '../types'
import { createText } from '../utils/factory'
import { uid } from '../utils/id'
import { VIDEO_MAX } from './model'

/** the shortest cue, ms */
export const CUE_MIN = 200
/** the longest cue text, characters */
export const CUE_TEXT_MAX = 500
/** the most cues a video holds */
export const MAX_CUES = 2000
/** ms a cue added on the timeline lasts (cut at the next cue) */
export const CUE_DEFAULT = 2000
/** the text size's range and default, as a share of the frame's short side */
export const CAPTION_SIZE_MIN = 0.02
export const CAPTION_SIZE_MAX = 0.12
export const CAPTION_SIZE_DEFAULT = 0.05
/** the font a document without a theme captions in (the editor's default text face) */
export const CAPTION_FONT_DEFAULT = 'Inter'
/** the safe margin from the frame's edge, as a share of the frame */
export const CAPTION_MARGIN = 0.05
/** the plate behind the text: dark and translucent (document content, both themes alike) */
export const CAPTION_PLATE = 'rgba(0, 0, 0, 0.62)'
const CAPTION_OUTLINE = '#000000'
const CAPTION_WEIGHT = 600
const CAPTION_LINE_HEIGHT = 1.25

export const CAPTION_BACKGROUNDS = ['plate', 'outline', 'none'] as const
export const CAPTION_POSITIONS = ['bottom', 'top'] as const

/** a cue without its id: what a subtitle file or the AI gives */
export type CueInput = Omit<CaptionCue, 'id'> & { id?: string }

/** why a cue cannot be added: one too many, past the video's end, no room before the next cue */
export type CueRefusal = 'too-many' | 'past-end' | 'no-room'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** a cue's text as kept: line breaks as \n, at most 500 characters */
export const cueText = (text: string): string =>
  [...text.replace(/\r\n?/g, '\n')].slice(0, CUE_TEXT_MAX).join('')

/**
 * Cues as the model keeps them: whole ms, from 0 to the 30-minute end, at least 200 ms,
 * text at most 500 characters; sorted by start; a cue that would overlap the next one is
 * cut at its start (one left shorter than 200 ms is dropped); at most 2000.
 */
export function fitCues(cues: readonly CueInput[]): CaptionCue[] {
  const fitted: CaptionCue[] = []
  for (const c of cues) {
    if (!finite(c.start) || !finite(c.end)) continue
    const start = Math.round(Math.min(Math.max(0, c.start), VIDEO_MAX - CUE_MIN))
    const end = Math.round(Math.min(VIDEO_MAX, Math.max(start + CUE_MIN, c.end)))
    fitted.push({ id: c.id || uid(), start, end, text: cueText(String(c.text ?? '')) })
  }
  fitted.sort((a, b) => a.start - b.start)
  const out: CaptionCue[] = []
  fitted.forEach((c, i) => {
    const next = fitted[i + 1]
    const end = next ? Math.min(c.end, next.start) : c.end
    if (end - c.start >= CUE_MIN) out.push(end === c.end ? c : { ...c, end })
  })
  return out.slice(0, MAX_CUES)
}

/** a well-formed style from a file: the fields above in range, the rest dropped */
export function sanitizeCaptionStyle(v: unknown): CaptionStyle | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const out: CaptionStyle = {}
  if (isFontFamilyName(o.font)) out.font = o.font
  if (finite(o.size) && o.size >= CAPTION_SIZE_MIN && o.size <= CAPTION_SIZE_MAX) out.size = o.size
  if (isPlainColor(o.color)) out.color = o.color
  if ((CAPTION_BACKGROUNDS as readonly unknown[]).includes(o.background))
    out.background = o.background as CaptionStyle['background']
  if ((CAPTION_POSITIONS as readonly unknown[]).includes(o.position))
    out.position = o.position as CaptionStyle['position']
  return Object.keys(out).length ? out : undefined
}

/** a file's captions: the well-formed cues, fitted; undefined when nothing is left */
export function sanitizeCaptions(v: unknown): Captions | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined
  const o = v as Record<string, unknown>
  const raw = Array.isArray(o.cues) ? o.cues : []
  const cues = fitCues(
    raw.filter(
      (c): c is CaptionCue =>
        typeof c === 'object' &&
        c !== null &&
        typeof (c as CaptionCue).id === 'string' &&
        !!(c as CaptionCue).id &&
        finite((c as CaptionCue).start) &&
        finite((c as CaptionCue).end) &&
        (c as CaptionCue).end > (c as CaptionCue).start &&
        typeof (c as CaptionCue).text === 'string',
    ),
  )
  const style = sanitizeCaptionStyle(o.style)
  if (!cues.length && !style) return undefined
  return style ? { cues, style } : { cues }
}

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
 * 30-minute end, or less than 200 ms is free there.
 */
export function cueSlot(
  doc: Pick<ArtboardDocument, 'captions'>,
  at: number,
  ms = CUE_DEFAULT,
): { start: number; end: number } | CueRefusal {
  const cues = cuesOf(doc)
  if (cues.length >= MAX_CUES) return 'too-many'
  let start = Math.round(Math.max(0, at))
  const inside = cues.find((c) => c.start <= start && start < c.end)
  if (inside) start = inside.end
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
): { doc: D; id: string } | { refusal: CueRefusal } {
  const slot = cueSlot(doc, at, ms)
  if (typeof slot === 'string') return { refusal: slot }
  const cues = fitCues([...cuesOf(doc), { id, ...slot, text }])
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
  patch: Partial<Pick<CaptionCue, 'start' | 'end' | 'text'>>,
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
  next[i] = {
    ...cue,
    start: Math.round(start),
    end: Math.round(end),
    ...(patch.text !== undefined ? { text: cueText(patch.text) } : {}),
  }
  return withCaptions(doc, { ...doc.captions, cues: fitCues(next) })
}

/** `doc` without the cue `id`; itself when there is none */
export function removeCue<D extends ArtboardDocument>(doc: D, id: string): D {
  const cues = cuesOf(doc)
  if (!cues.some((c) => c.id === id)) return doc
  return withCaptions(doc, { ...doc.captions, cues: cues.filter((c) => c.id !== id) })
}

/** `doc` with every cue replaced by `cues` (fitted; new ids where they have none) */
export function replaceCues<D extends ArtboardDocument>(doc: D, cues: readonly CueInput[]): D {
  return withCaptions(doc, { ...doc.captions, cues: fitCues(cues) })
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
export function captionAt(
  doc: Pick<ArtboardDocument, 'captions'>,
  t: number,
): CaptionCue | null {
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

/** the style with its defaults filled in */
export function captionStyle(
  doc: Pick<ArtboardDocument, 'captions' | 'theme'>,
): Required<CaptionStyle> {
  const s = doc.captions?.style ?? {}
  return {
    font: s.font ?? doc.theme?.fonts.minor ?? CAPTION_FONT_DEFAULT,
    size: s.size ?? CAPTION_SIZE_DEFAULT,
    color: s.color ?? '#FFFFFF',
    background: s.background ?? 'plate',
    position: s.position ?? 'bottom',
  }
}

/** a cue laid out on a frame (frame px) */
export interface CaptionBox {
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
export const captionFont = (family: string, size: number): string =>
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
  style: Required<CaptionStyle>,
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
 * the exports wrap it with the same fonts): the plate as its box colour, its lines broken
 * where `captionBox` broke them; the box runs to the safe margin on the far side and holds
 * the text against its near edge, so a line the browser wraps differently grows inwards.
 */
export function captionElement(
  box: CaptionBox,
  frame: { width: number; height: number },
  style: Required<CaptionStyle>,
): TextElement {
  const margin = Math.round(CAPTION_MARGIN * frame.height)
  // one px each side for the browser's own rounding of the measured lines
  const x = box.x - 1
  return createText({
    id: 'caption',
    name: 'Caption',
    x,
    y: margin,
    width: box.width + 2,
    height: frame.height - 2 * margin,
    text: box.lines.join('\n'),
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
}

/** the caption to draw `t` ms into the video on a `frame`, or null when none shows */
export function captionLayout(
  doc: Pick<ArtboardDocument, 'captions' | 'theme'>,
  t: number,
  frame: { width: number; height: number },
  measurer?: LineMeasurer,
): { cue: CaptionCue; box: CaptionBox; element: TextElement } | null {
  const cue = captionAt(doc, t)
  if (!cue) return null
  const style = captionStyle(doc)
  const box = captionBox(cue.text, frame, style, measurer)
  return { cue, box, element: captionElement(box, frame, style) }
}
