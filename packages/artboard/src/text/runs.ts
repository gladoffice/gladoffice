// SPDX-License-Identifier: Apache-2.0
import { hrefLink, safeLinkUrl } from '../utils/links'
import { isFontStretch } from './axes'
import type { ParagraphProps, TextElement, TextParagraph, TextRun, TextRunStyle } from '../types'

/**
 * The rich-text model of a text element (docs/spec/editors.md, Rich text): paragraphs of
 * runs that override the element's base style. `text` always mirrors the run texts joined
 * by `\n`, and `paragraphs` is kept canonical (absent when nothing is overridden). Every
 * change to styled text goes through this module so the two never drift.
 */

export const RUN_STYLE_KEYS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStretch',
  'italic',
  'underline',
  'strike',
  'color',
  'letterSpacing',
  'baseline',
  'textTransform',
  'href',
  'highlight',
] as const satisfies readonly (keyof TextRunStyle)[]

export type RunStyleKey = (typeof RUN_STYLE_KEYS)[number]

/** a run's resolved look: the base style with its overrides applied */
export type ResolvedRunStyle = Required<TextRunStyle>

/**
 * Where a fixed-height box's text block sits, as a fraction of the free height (schema 3):
 * 0 top, 0.5 middle, 1 bottom. A box that grows with its text has no free height.
 */
export function verticalShift(el: TextElement): 0 | 0.5 | 1 {
  if (el.autoHeight !== false) return 0
  return el.verticalAlign === 'middle' ? 0.5 : el.verticalAlign === 'bottom' ? 1 : 0
}

export function baseStyle(el: TextElement): ResolvedRunStyle {
  return {
    fontFamily: el.fontFamily,
    fontSize: el.fontSize,
    fontWeight: el.fontWeight,
    fontStretch: el.fontStretch ?? 100,
    italic: el.italic,
    underline: el.underline,
    strike: el.strike,
    color: el.color,
    letterSpacing: el.letterSpacing,
    baseline: el.baseline ?? 'none',
    textTransform: el.textTransform ?? 'none',
    // links and highlights belong to runs
    href: '',
    highlight: '',
  }
}

/** a run's overrides only (no text) */
export function runOverrides(run: TextRunStyle): TextRunStyle {
  const out: Record<string, unknown> = {}
  for (const k of RUN_STYLE_KEYS) if (run[k] !== undefined) out[k] = run[k]
  return out as TextRunStyle
}

export function hasOverrides(run: TextRunStyle): boolean {
  return RUN_STYLE_KEYS.some((k) => run[k] !== undefined)
}

export function resolveStyle(el: TextElement, run: TextRunStyle): ResolvedRunStyle {
  return { ...baseStyle(el), ...runOverrides(run) }
}

/** The element's paragraphs; plain text reads as one unstyled run per line. */
export function textParagraphs(el: Pick<TextElement, 'text' | 'paragraphs'>): TextParagraph[] {
  if (el.paragraphs?.length) return el.paragraphs
  return el.text.split('\n').map((line) => ({ runs: [{ text: line }] }))
}

/**
 * The paragraphs as a box lays them out: its text begins and ends at its margins, so the space
 * before the first paragraph and after the last one does not count, as in PowerPoint.
 */
export function laidParagraphs(el: Pick<TextElement, 'text' | 'paragraphs'>): TextParagraph[] {
  const all = textParagraphs(el)
  return all.map((p, i) => {
    const { spaceBefore, spaceAfter, ...rest } = p
    return {
      ...rest,
      ...(i && spaceBefore ? { spaceBefore } : {}),
      ...(i < all.length - 1 && spaceAfter ? { spaceAfter } : {}),
    }
  })
}

export function paragraphsText(paragraphs: TextParagraph[]): string {
  return paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n')
}

export function textFamilies(el: TextElement): string[] {
  const out = new Set<string>()
  for (const p of textParagraphs(el)) {
    if (p.marker) out.add(p.marker.fontFamily ?? el.fontFamily)
    for (const r of p.runs) out.add(r.fontFamily ?? el.fontFamily)
  }
  return [...out]
}

/** every run with a style, including the empty run of an empty paragraph */
export function allRuns(el: TextElement): TextRun[] {
  return textParagraphs(el).flatMap((p) => p.runs)
}

const sameOverrides = (a: TextRunStyle, b: TextRunStyle) =>
  RUN_STYLE_KEYS.every((k) => a[k] === b[k])

const PARAGRAPH_KEYS = [
  'inherited',
  'marker',
  'align',
  'spaceBefore',
  'spaceAfter',
  'level',
  'rtl',
] as const satisfies readonly (keyof ParagraphProps)[]

/** A paragraph's own properties: valid ones that differ from the box (`el`), if given. */
export function paragraphProps(
  p: Record<string, unknown> | undefined,
  el?: Pick<TextElement, 'align'>,
): ParagraphProps {
  const out: ParagraphProps = {}
  if (!p) return out
  if (p.inherited && typeof p.inherited === 'object') out.inherited = p.inherited
  const m = p.marker as ParagraphProps['marker']
  if (
    m &&
    typeof m.text === 'string' &&
    [m.x, m.indent, m.width, m.height].every((v) => typeof v === 'number' && Number.isFinite(v))
  ) {
    out.marker = { text: m.text, x: m.x, indent: m.indent, width: m.width, height: m.height }
    for (const k of RUN_STYLE_KEYS) {
      const v = cleanOverride(k, m[k])
      if (v !== undefined) Object.assign(out.marker, { [k]: v })
    }
    if (typeof m.image === 'string' && /^data:image\/(png|jpeg|gif);base64,/i.test(m.image))
      out.marker.image = m.image
    if (m.soft === true) out.marker.soft = true
    if (typeof m.numType === 'string' && /^[a-zA-Z0-9]{1,32}$/.test(m.numType)) {
      out.marker.numType = m.numType
      if (Number.isInteger(m.startAt) && m.startAt! > 1 && m.startAt! <= 32767)
        out.marker.startAt = m.startAt
    }
  }
  if (ALIGNS.has(p.align as string) && p.align !== el?.align)
    out.align = p.align as TextParagraph['align']
  for (const k of ['spaceBefore', 'spaceAfter'] as const) {
    const v = p[k]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 2000) out[k] = v
  }
  const level = p.level
  if (typeof level === 'number' && Number.isInteger(level) && level > 0 && level <= 8)
    out.level = level
  if (p.rtl === true) out.rtl = true
  return out
}
const ALIGNS = new Set(['left', 'center', 'right', 'justify'])
const hasProps = (p: ParagraphProps) => PARAGRAPH_KEYS.some((k) => p[k] !== undefined)

/**
 * Bring `el.paragraphs` into canonical form and refresh `el.text` (mutates `el`):
 * overrides equal to the base go, an override every run shares moves into the base,
 * equal neighbours merge, empty runs go (an empty paragraph keeps one), and
 * `paragraphs` is removed when no run overrides anything.
 */
export function normalizeText(el: TextElement): void {
  if (!el.paragraphs) return
  const paras = el.paragraphs.length ? el.paragraphs : [{ runs: [] }]
  // the base and every override, without undefined keys (immer drafts keep them otherwise)
  let runs = paras.map((p) =>
    (p.runs.length ? p.runs : [{ text: '' }]).map((r) => ({ text: r.text, ...runOverrides(r) })),
  )
  const strip = () => {
    const base = baseStyle(el)
    for (const line of runs)
      for (const r of line)
        for (const k of RUN_STYLE_KEYS) if (r[k] === base[k]) delete (r as TextRunStyle)[k]
  }
  strip()
  // an override every run shares belongs to the base (links and highlights belong to runs)
  const flat = runs.flat()
  for (const k of RUN_STYLE_KEYS) {
    if (k === 'href' || k === 'highlight') continue
    const v = flat[0][k]
    if (v !== undefined && flat.every((r) => r[k] === v))
      (el as unknown as Record<string, unknown>)[k] = v
  }
  strip()
  runs = runs.map((line) => {
    const kept = line.filter((r) => r.text.length > 0)
    if (!kept.length) return [line[0]]
    const merged: TextRun[] = []
    for (const r of kept) {
      const prev = merged[merged.length - 1]
      if (prev && sameOverrides(prev, r)) prev.text += r.text
      else merged.push(r)
    }
    return merged
  })
  // paragraph properties stay with their paragraph, minus those equal to the box
  const props = paras.map((p) => paragraphProps(p as unknown as Record<string, unknown>, el))
  const paragraphs = runs.map((line, i) => ({ ...props[i], runs: line }))
  el.text = paragraphsText(paragraphs)
  if (runs.some((line) => line.some(hasOverrides)) || props.some(hasProps))
    el.paragraphs = paragraphs
  else delete el.paragraphs
}

/** Replace the element's content with these paragraphs (canonicalised; mutates `el`). */
export function setParagraphs(el: TextElement, paragraphs: TextParagraph[]): void {
  el.paragraphs = paragraphs.map((p) => ({
    ...paragraphProps(p as unknown as Record<string, unknown>),
    runs: p.runs.map((r) => ({ ...r })),
  }))
  normalizeText(el)
}

/**
 * The paragraphs a plain-text range touches: a collapsed range touches the caret's
 * paragraph; a range ending right at a paragraph start does not touch that paragraph.
 */
export function paragraphsIn(el: TextElement, start: number, end: number): number[] {
  const out: number[] = []
  let pos = 0
  textParagraphs(el).forEach((p, i) => {
    const a = pos
    const b = a + p.runs.reduce((n, r) => n + r.text.length, 0)
    pos = b + 1
    if (start === end ? start >= a && start <= b : start <= b && end > a) out.push(i)
  })
  return out
}

/**
 * Whether Tab changes the list level (PowerPoint): the box is a list, or the paragraphs carry
 * their own markers, and the caret sits at a list paragraph's start or the selection spans
 * whole paragraphs (from a paragraph's start to the end of one).
 */
export function tabChangesLevel(el: TextElement, start: number, end: number): boolean {
  const all = textParagraphs(el)
  const boxList = !!el.listStyle && el.listStyle !== 'none'
  let pos = 0
  const bounds = all.map((p) => {
    const a = pos
    pos = a + p.runs.reduce((n, r) => n + r.text.length, 0) + 1
    return { a, b: pos - 1, list: boxList || !!p.marker }
  })
  const touched = paragraphsIn(el, start, end).map((i) => bounds[i]!)
  if (!touched.length || !touched.every((p) => p.list)) return false
  if (start === end) return start === touched[0]!.a
  return start === touched[0]!.a && end >= touched.at(-1)!.b
}

/**
 * Change paragraph properties (alignment, spacing, level) of the paragraphs a range
 * touches, or of every paragraph without a range (mutates `el`).
 */
export function formatParagraphs(
  el: TextElement,
  range: { start: number; end: number } | null,
  fn: (p: ParagraphProps) => ParagraphProps,
): void {
  const touched = new Set(range ? paragraphsIn(el, range.start, range.end) : null)
  setParagraphs(
    el,
    textParagraphs(el).map((p, i) => {
      if (range && !touched.has(i)) return p
      const { runs, ...props } = p
      return { ...fn(props), runs }
    }),
  )
}

/**
 * A paragraph turned to the given direction. An alignment is a side of the page whatever the
 * direction (PowerPoint's `algn`), so text at the edge it starts from moves to the new one, as
 * PowerPoint's own buttons do; centred and justified text, and one that has that direction, stay.
 */
export function directed<P extends ParagraphProps>(
  p: P,
  rtl: boolean,
  box: Pick<TextElement, 'align'>,
): P {
  if (!!p.rtl === rtl) return p
  const { rtl: _was, ...rest } = p
  const [from, to] = rtl ? (['left', 'right'] as const) : (['right', 'left'] as const)
  const align = (p.align ?? box.align) === from ? { align: to } : {}
  return { ...rest, ...align, ...(rtl ? { rtl } : {}) } as P
}

/** the alignment as in a mirror: centred and justified stay */
export const mirrored = (align: TextElement['align']): TextElement['align'] =>
  align === 'left' ? 'right' : align === 'right' ? 'left' : align

/** Align the whole box: paragraphs aligned on their own follow it (mutates `el`). */
export function alignBox(el: TextElement, align: TextElement['align']): void {
  el.align = align
  if (!el.paragraphs) return
  el.paragraphs = el.paragraphs.map(({ align: _own, ...p }) => p)
  normalizeText(el)
}

/** Replace the content with plain text in the base style (mutates `el`). */
export function setPlainText(el: TextElement, text: string): void {
  el.text = text
  delete el.paragraphs
}

/** split the runs at plain-text offsets so [start, end) is covered by whole runs */
function splitAt(el: TextElement, start: number, end: number) {
  let pos = 0
  return textParagraphs(el).map((p, pi) => {
    if (pi > 0) pos += 1 // the line break
    const out: { run: TextRun; inside: boolean }[] = []
    for (const run of p.runs) {
      const a = pos
      const b = pos + run.text.length
      pos = b
      const cuts = [a, Math.min(Math.max(start, a), b), Math.min(Math.max(end, a), b), b]
      for (let i = 0; i < 3; i++) {
        const [s, e] = [cuts[i], cuts[i + 1]]
        if (e > s)
          out.push({ run: { ...run, text: run.text.slice(s - a, e - a) }, inside: i === 1 })
      }
      // an empty paragraph is inside a range that spans its line
      if (a === b) out.push({ run: { ...run }, inside: start <= a && a <= end && start < end })
    }
    return out
  })
}

/**
 * Style the text between plain-text offsets [start, end): `patch` gives the overrides for
 * a run from its resolved style (a constant patch sets them outright).
 */
export function styleRange(
  el: TextElement,
  start: number,
  end: number,
  patch: TextRunStyle | ((style: ResolvedRunStyle) => TextRunStyle),
): void {
  if (end <= start) return
  const fn = typeof patch === 'function' ? patch : () => patch
  const own = textParagraphs(el)
  const paragraphs = splitAt(el, start, end).map((pieces, i) => ({
    ...own[i],
    runs: pieces.map(({ run, inside }) =>
      inside ? { ...run, ...fn(resolveStyle(el, run)) } : run,
    ),
  }))
  setParagraphs(el, paragraphs)
}

/**
 * Style the whole box: the base gets `patch` and every run that overrides one of the
 * patched properties gets it from its own resolved style. A constant patch therefore
 * clears those overrides; a relative one (size + 2) keeps mixed sizes mixed.
 */
export function styleWhole(
  el: TextElement,
  patch: TextRunStyle | ((style: ResolvedRunStyle) => TextRunStyle),
): void {
  const fn = typeof patch === 'function' ? patch : () => patch
  const runs = el.paragraphs?.map((p) => ({
    ...p,
    runs: p.runs.map((r) => {
      const own = fn(resolveStyle(el, r))
      const next: TextRun = { ...r }
      for (const k of RUN_STYLE_KEYS)
        if (own[k] !== undefined && r[k] !== undefined)
          (next as unknown as Record<string, unknown>)[k] = own[k]
      return next
    }),
  }))
  Object.assign(el, runOverrides(fn(baseStyle(el))))
  // the normal width is the absent one
  if (el.fontStretch === 100) delete el.fontStretch
  if (runs) setParagraphs(el, runs)
}

/** Remove the given overrides from every run (all of them by default). */
export function clearRunStyles(el: TextElement, keys: readonly RunStyleKey[] = RUN_STYLE_KEYS) {
  if (!el.paragraphs) return
  setParagraphs(
    el,
    el.paragraphs.map((p) => ({
      ...p,
      runs: p.runs.map((r) => {
        const next: TextRun = { ...r }
        for (const k of keys) delete next[k]
        return next
      }),
    })),
  )
}

/**
 * The resolved style shared by all text in [start, end): a property is undefined where the
 * range mixes values. A collapsed range reads the character before it.
 */
export function rangeStyle(el: TextElement, start: number, end: number): TextRunStyle {
  const [s, e] = end > start ? [start, end] : [Math.max(0, start - 1), Math.max(0, start - 1) + 1]
  const inside = splitAt(el, s, e)
    .flat()
    .filter((p) => p.inside && p.run.text.length > 0)
    .map((p) => resolveStyle(el, p.run))
  if (!inside.length) return baseStyle(el)
  const out: Record<string, unknown> = {}
  for (const k of RUN_STYLE_KEYS) {
    const v = inside[0][k]
    if (inside.every((st) => st[k] === v)) out[k] = v
  }
  return out as TextRunStyle
}

/** Multiply run font sizes by `factor` too (box scaling); `min` floors every size. */
export function scaleRunSizes(
  el: Pick<TextElement, 'paragraphs'>,
  factor: number,
  min: number,
): void {
  if (!el.paragraphs) return
  el.paragraphs = el.paragraphs.map((p) => ({
    ...p,
    runs: p.runs.map((r) =>
      r.fontSize === undefined ? r : { ...r, fontSize: Math.max(min, r.fontSize * factor) },
    ),
  }))
}

/** Size `target` as `source` scaled by `factor` (a box scaled by its corner handle). */
export function scaleTextFrom(
  target: TextElement,
  source: TextElement,
  factor: number,
  min: number,
): void {
  target.fontSize = Math.max(min, source.fontSize * factor)
  if (!source.paragraphs) return
  target.paragraphs = source.paragraphs
  scaleRunSizes(target, factor, min)
}

/** Map every run colour override (recolour). */
export function mapRunColors(el: TextElement, fn: (color: string) => string): void {
  if (!el.paragraphs) return
  setParagraphs(
    el,
    el.paragraphs.map((p) => ({
      ...p,
      runs: p.runs.map((r) => mapRunColor(r, fn)),
      // an imported list marker carries its own colour
      ...(p.marker ? { marker: mapRunColor(p.marker, fn) } : {}),
    })),
  )
}

/** a run with its colour and highlight mapped */
export function mapRunColor<R extends TextRunStyle>(run: R, fn: (color: string) => string): R {
  const out = { ...run }
  if (run.color !== undefined) out.color = fn(run.color)
  if (run.highlight !== undefined) out.highlight = fn(run.highlight)
  return out
}

/**
 * Rewrite the text with a function that keeps line structure (field filling). Runs are
 * rewritten one by one; when that does not give the same text as rewriting the whole
 * string (a field split across runs), the element falls back to plain text.
 */
export function replaceText(el: TextElement, fn: (text: string) => string): void {
  const whole = fn(el.text)
  if (!el.paragraphs) {
    el.text = whole
    return
  }
  const paragraphs = el.paragraphs.map((p) => ({
    ...p,
    runs: p.runs.map((r) => ({ ...r, text: fn(r.text) })),
  }))
  if (paragraphsText(paragraphs) === whole) setParagraphs(el, paragraphs)
  else setPlainText(el, whole)
}

/**
 * Replace the plain-text range [start, end) with `text` (mutates `el`): the new text takes
 * the style of the run the range starts in; the other runs keep theirs.
 */
export function replaceRange(el: TextElement, start: number, end: number, text: string): void {
  if (!el.paragraphs) {
    el.text = el.text.slice(0, start) + text + el.text.slice(end)
    return
  }
  let pos = 0
  let placed = false
  const paragraphs = el.paragraphs.map((p, pi) => {
    if (pi > 0) pos += 1
    const runs = p.runs.map((r, ri) => {
      const a = pos
      const b = a + r.text.length
      pos = b
      if (placed) {
        // a later run loses the part the range covers
        const from = Math.max(start, a)
        const to = Math.min(end, b)
        return to > from ? { ...r, text: r.text.slice(0, from - a) + r.text.slice(to - a) } : r
      }
      // the run the range starts in (at a paragraph's end: its last run) takes the new text
      const last = ri === p.runs.length - 1
      if (start < a || start > b || (start === b && !last)) return r
      placed = true
      return { ...r, text: r.text.slice(0, start - a) + text + r.text.slice(Math.min(end, b) - a) }
    })
    return { ...p, runs }
  })
  // a range across paragraphs cannot be cut from runs: the check below falls back
  const whole = el.text.slice(0, start) + text + el.text.slice(end)
  if (paragraphsText(paragraphs) === whole) setParagraphs(el, paragraphs)
  else setPlainText(el, whole)
}

// ───────────────────────── reading untrusted files

/** a plain CSS colour from a file: hex, rgb()/rgba() or a name, nothing that could load */
export function isPlainColor(v: unknown): v is string {
  return typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i.test(v)
}

/**
 * A font family name ("M+ 1p", "Rock & Roll", "Hoefler Text's"): any character a font names
 * itself with, but none that ends a quoted name in a stylesheet or starts markup, and none a
 * font list or a URL is told apart by. A style quotes it (`cssFamily`), markup escapes it.
 */
export const FONT_FAMILY = /^[^\p{C}\p{Zl}\p{Zp}"\\,:;{}<>]{1,100}$/u

/** The first family of a CSS `font-family` list, unquoted: the design's own family. */
export function firstFamily(fontFamily: string): string {
  const first = fontFamily.split(',')[0] ?? ''
  return first.trim().replace(/^(['"])(.*)\1$/, '$2')
}

export function isFontFamilyName(v: unknown): v is string {
  return typeof v === 'string' && FONT_FAMILY.test(v)
}

/** a font weight from a file: an integer from 1 to 1000 */
export function isFontWeight(v: unknown): v is number {
  return Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1000
}

const TRANSFORMS = new Set(['none', 'uppercase', 'lowercase', 'capitalize'])

/** a run's link: `page:<page id>`, a slide show step, or a plain web, mail or phone address */
export const isRunHref = (v: unknown): v is string =>
  typeof v === 'string' &&
  (/^page:[\w-]+$/.test(v) ||
    /^show:(first|last|next|previous|last-viewed|end)$/.test(v) ||
    safeLinkUrl(v) === v)

function cleanOverride(k: RunStyleKey, v: unknown): unknown {
  switch (k) {
    case 'fontFamily':
      return isFontFamilyName(v) ? v : undefined
    case 'color':
    case 'highlight':
      return isPlainColor(v) ? v : undefined
    case 'fontSize':
      return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 4000 ? v : undefined
    case 'fontWeight':
      return isFontWeight(v) ? v : undefined
    case 'fontStretch':
      return isFontStretch(v) ? v : undefined
    case 'letterSpacing':
      return typeof v === 'number' && Number.isFinite(v) ? v : undefined
    case 'baseline':
      return v === 'super' || v === 'sub' || v === 'none' ? v : undefined
    case 'textTransform':
      return typeof v === 'string' && TRANSFORMS.has(v) ? v : undefined
    case 'href':
      return isRunHref(v) ? v : undefined
    default:
      return typeof v === 'boolean' ? v : undefined
  }
}

/**
 * `paragraphs` read from a file, validated against `text`: malformed overrides are
 * dropped; malformed structure, or runs that do not join to `text`, give null. The runs
 * keep their formatting as written (a table cell stores its runs this way).
 */
export function cleanParagraphs(raw: unknown, text: unknown): TextParagraph[] | null {
  if (typeof text !== 'string' || !Array.isArray(raw) || !raw.length) return null
  const paragraphs: TextParagraph[] = []
  for (const p of raw) {
    const runs = (p as { runs?: unknown })?.runs
    if (!Array.isArray(runs)) return null
    const clean: TextRun[] = []
    for (const r of runs) {
      if (typeof r !== 'object' || r === null || typeof (r as TextRun).text !== 'string')
        return null
      const run: Record<string, unknown> = { text: (r as TextRun).text }
      for (const k of RUN_STYLE_KEYS) {
        const v = cleanOverride(k, (r as Record<string, unknown>)[k])
        if (v !== undefined) run[k] = v
      }
      clean.push(run as unknown as TextRun)
    }
    paragraphs.push({ ...paragraphProps(p as Record<string, unknown>), runs: clean })
  }
  return paragraphsText(paragraphs) === text ? paragraphs : null
}

/**
 * Validate `paragraphs` read from a file (mutates `el`): malformed overrides are dropped,
 * malformed structure or runs that do not join to `text` drop the runs (`text` wins).
 */
export function sanitizeParagraphs(el: TextElement): void {
  const raw = (el as unknown as Record<string, unknown>).paragraphs
  if (raw === undefined) return
  const paragraphs = cleanParagraphs(raw, el.text)
  if (!paragraphs) return void delete (el as unknown as Record<string, unknown>).paragraphs
  setParagraphs(el, paragraphs)
}

/** a run link as the page reads it: `data-link-page`, `data-link-show` or `data-link-url` (present, HTML) */
export function runLinkAttrs(
  el: TextElement,
  run: TextRunStyle,
): { page?: string; url?: string; show?: string } {
  const href = resolveStyle(el, run).href
  if (!href) return {}
  if (href.startsWith('page:')) return { page: href.slice(5) }
  if (href.startsWith('show:')) {
    const link = hrefLink(href)
    return link && 'show' in link ? { show: link.show } : {}
  }
  const url = safeLinkUrl(href)
  return url ? { url } : {}
}
