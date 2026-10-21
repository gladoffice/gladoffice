// SPDX-License-Identifier: Apache-2.0
// Empty picture frames through PowerPoint (docs/spec/pptx-mapping.md, Empty picture
// frames): written as a grey shape whose alternative text marks it and carries what the
// frame is, read back from that marker.
import {
  ELEMENT_ROLES,
  NEUTRAL_FILTERS,
  createImage,
  type ImageElement,
  type ImageFilters,
} from '@gladoffice/artboard/model'

/** the alternative text (`p:cNvPr descr`) that marks a shape as an empty frame */
export const FRAME_MARKER = 'gladoffice:frame'
/** the light grey of the editor's empty frame, and the outline it gets without a border */
export const FRAME_FILL = '#E8EAF0'
export const FRAME_LINE = '#AAB2C5'

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isString = (v: unknown): v is string => typeof v === 'string' && v.length <= 512
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const isRecolorHex = (v: unknown) =>
  typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v)
const unit = (v: unknown) => isNumber(v) && v >= 0 && v <= 1
const roles = new Set<string>(ELEMENT_ROLES)

/** the frame's own fields the marker carries, each with what a value must be */
const FIELDS: Record<string, (v: unknown) => boolean> = {
  role: (v) => isString(v) && roles.has(v),
  name: isString,
  opacity: unit,
  locked: (v) => typeof v === 'boolean',
  radius: (v) => v === 'circle' || (isNumber(v) && v >= 0),
  mask: (v) => isString(v) && /^[\w:-]+$/.test(v),
  borderColor: isHex,
  borderWidth: (v) => isNumber(v) && v >= 0,
  filters: (v) => !!v && typeof v === 'object',
  recolor: (v) => {
    const r = v as Record<string, unknown> | null
    if (!r || typeof r !== 'object') return false
    if (r.kind === 'grayscale') return true
    if (r.kind === 'biLevel') return unit(r.threshold)
    if (r.kind === 'duotone')
      return Array.isArray(r.colors) && r.colors.length === 2 && r.colors.every(isRecolorHex)
    if (r.kind === 'clrChange')
      return isRecolorHex(r.from) && isRecolorHex(r.to) && typeof r.useA === 'boolean'
    return false
  },
  cropX: unit,
  cropY: unit,
  cropScale: (v) => isNumber(v) && v >= 1,
  naturalAspect: (v) => isNumber(v) && v >= 0,
  picture: (v) => isString(v) && /^[\w.-]+$/.test(v),
  pictureOrigin: (v) => isString(v) && /^[\w.-]+$/.test(v),
  custom: (v) => Array.isArray(v) && v.every(isString),
}

/** a frame's filters: each a known filter's finite number, else neutral */
function cleanFilters(raw: Record<string, unknown>): ImageFilters {
  const clean = { ...NEUTRAL_FILTERS }
  for (const k of Object.keys(clean) as (keyof ImageFilters)[])
    if (isNumber(raw[k])) clean[k] = raw[k]
  return clean
}

/** The marker of an empty frame: what differs from a new frame, as JSON after the marker. */
export function frameDescr(el: ImageElement): string {
  const fresh = createImage() as unknown as Record<string, unknown>
  const own = el as unknown as Record<string, unknown>
  const payload: Record<string, unknown> = {}
  for (const key of Object.keys(FIELDS)) {
    const v = own[key]
    if (v !== undefined && JSON.stringify(v) !== JSON.stringify(fresh[key])) payload[key] = v
  }
  return Object.keys(payload).length ? `${FRAME_MARKER} ${JSON.stringify(payload)}` : FRAME_MARKER
}

/** the alternative text with XML's entities read */
const unescape = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

/**
 * The frames marked in a shape's XML (a slide's shape, or a group with its children):
 * each marked `p:sp`'s `p:cNvPr id` and its alternative text, unescaped.
 */
export function frameMarkers(xml: string): Map<number, string> {
  const out = new Map<number, string>()
  if (!xml.includes(FRAME_MARKER)) return out
  for (const m of xml.matchAll(/<p:nvSpPr>\s*<p:cNvPr\b([^>]*)>/g)) {
    const id = /\bid="(\d+)"/.exec(m[1]!)?.[1]
    const descr = /\bdescr="([^"]*)"/.exec(m[1]!)?.[1]
    if (!id || descr === undefined) continue
    const text = unescape(descr)
    if (text === FRAME_MARKER || text.startsWith(`${FRAME_MARKER} `)) out.set(Number(id), text)
  }
  return out
}

/**
 * The frame a marker describes: its fields checked one by one (a value that does not fit
 * is left out); the box, the id, the source and anything else never come from it.
 */
export function frameFields(descr: string): Partial<ImageElement> {
  const json = descr.slice(FRAME_MARKER.length).trim()
  let raw: unknown
  try {
    raw = json ? JSON.parse(json) : {}
  } catch {
    return {}
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Record<string, unknown> = {}
  for (const [key, ok] of Object.entries(FIELDS)) {
    const v = (raw as Record<string, unknown>)[key]
    if (v !== undefined && ok(v)) out[key] = v
  }
  if (out.filters) out.filters = cleanFilters(out.filters as Record<string, unknown>)
  return out as Partial<ImageElement>
}
