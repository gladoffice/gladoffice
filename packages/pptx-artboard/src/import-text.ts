// SPDX-License-Identifier: Apache-2.0
// PPTX import: text boxes, their runs, styles and links (import.ts).
import {
  createText,
  normalizeText,
  NUMBER_STYLES,
  safeLinkUrl,
  warpDrawn,
  warpGlyphwise,
  type NumberStyle,
  type ElementLink,
  type TextElement,
  type TextParagraph,
  type TextRun,
} from '@gladoffice/artboard/model'
import type { Paragraph, TextBody, TextRun as PptxRun } from '@gladoffice/pptx-engine'
import type { RenderTextLayout } from '@gladoffice/pptx-render'
import { authored } from './table-styles'
import { stepOfAction } from './show-links'
import { EMU_PER_PX } from './units'
import { DATE_FIELD_TYPE, type SlideContext, css, note, round } from './import-context'

interface RunStyle {
  fontFamily: string
  fontSize: number
  fontWeight: number
  italic: boolean
  underline: boolean
  strike: boolean
  color: string
  letterSpacing: number
  baseline: 'none' | 'super' | 'sub'
  textTransform: 'none' | 'uppercase'
  href: string
  highlight: string
}

const STYLE_KEYS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'italic',
  'underline',
  'strike',
  'color',
  'letterSpacing',
  'baseline',
  'textTransform',
  'href',
  'highlight',
] as const

export function runStyle(run: PptxRun, fallbackFamily: string, pageIds: string[] = []): RunStyle {
  // nominal sizes: a shrinking box keeps PowerPoint's scale apart (`fontScale`)
  const pt = run.fontSize ?? 18
  const spacing = run.letterSpacing ?? run.letterSpacingInherited ?? 0
  return {
    fontFamily: run.fontFamily ?? fallbackFamily,
    fontSize: round(pt * 2),
    fontWeight: run.bold ? 700 : 400,
    italic: !!run.italic,
    underline: !!run.underline,
    strike: !!run.strike,
    color: css(run.color),
    letterSpacing: round((spacing / pt) * 1000) / 1000,
    baseline: run.baseline ? (run.baseline > 0 ? 'super' : 'sub') : 'none',
    textTransform: run.cap === 'all' ? 'uppercase' : 'none',
    href: runHref(run.hyperlink, pageIds),
    highlight: run.highlight ? css(run.highlight) : '',
  }
}

/** a run's link as the artboard keeps it: `page:<id>` or a safe web address */
function runHref(target: string | undefined, pageIds: string[]): string {
  if (!target) return ''
  const slide = /^slide:(\d+)$/.exec(target)
  if (slide) {
    const page = pageIds[Number(slide[1])]
    return page ? `page:${page}` : ''
  }
  // PowerPoint's show actions are slide steps
  if (target.startsWith('action:')) {
    const step = stepOfAction(target.slice(7))
    return step ? `show:${step}` : ''
  }
  return safeLinkUrl(target) ?? ''
}

function inheritedStyle(p: Paragraph, fallback: string) {
  const values: NonNullable<TextParagraph['inherited']> = {}
  for (const run of p.runs) {
    if (run.paraMark && p.runs.length > 1) continue
    const style = runStyle(run, fallback)
    for (const key of ['fontFamily', 'fontSize', 'fontWeight', 'italic', 'color'] as const) {
      if (key === 'fontFamily' && !run.fontImplicit) continue
      if (!authored(run.styleSrc?.[key === 'fontWeight' ? 'bold' : key]))
        Object.assign(values, { [key]: style[key] })
    }
    if (run.letterSpacing === undefined)
      values.letterSpacing = (run.letterSpacingInherited ?? 0) / (run.fontSize ?? 18)
  }
  return values
}

/**
 * What PowerPoint's AutoCorrect makes of `-->`, `<--`, `==>`, `<==`, `<=>`, `:)`, `:|` and `:(`:
 * Wingdings characters, a font few systems but Windows have.
 */
const AUTOCORRECTED: Record<string, string> = {
  '\uf0e0': '→',
  '\uf0df': '←',
  '\uf0e8': '➔',
  '\uf0e7': '⬅',
  '\uf0f3': '⇔',
  '\uf04a': '☺',
  '\uf04b': '😐',
  '\uf04c': '☹',
}
const autocorrected = (run: PptxRun): PptxRun => {
  const text = [...run.text].map((c) => AUTOCORRECTED[c] ?? c).join('')
  const font = run.fontFamily ?? ''
  if (text === run.text || /^(webdings|symbol|wingdings \d)/i.test(font)) return run
  // in the run's own font when `a:sym` names Wingdings, else in the box's
  return { ...run, text, ...(font === 'Wingdings' ? { fontFamily: undefined } : {}) }
}

/** artboard paragraphs from engine paragraphs; `\n` (a soft break) starts a new one */
function textRuns(body: TextBody, layout: RenderTextLayout | undefined, pageIds: string[] = []) {
  const fallback =
    layout?.lines.flatMap((l) => l.runs).find((r) => !r.isBullet)?.fontFamily ?? 'Calibri'
  const look = (run: PptxRun) => runStyle(run, fallback, pageIds)
  const paragraphs: Array<Array<TextRun & RunStyle>> = []
  const source: Paragraph[] = []
  /** whether each artboard paragraph starts or ends its pptx paragraph (soft breaks split one) */
  const edges: Array<{ first: boolean; last: boolean }> = []
  for (const p of body.paragraphs) {
    let first = true
    let line: Array<TextRun & RunStyle> = []
    const mark = p.runs.find((r) => r.paraMark) ?? p.runs[0]
    for (const own of p.runs) {
      if (own.paraMark) continue
      const run = autocorrected(own)
      const style = look(run)
      const parts = run.text.split('\n')
      parts.forEach((part, i) => {
        if (i > 0) {
          paragraphs.push(line)
          source.push(p)
          edges.push({ first, last: false })
          first = false
          line = []
        }
        if (part) line.push({ text: part, ...style })
      })
    }
    if (!line.length) line.push({ text: '', ...look(mark ?? { text: '' }) })
    paragraphs.push(line)
    source.push(p)
    edges.push({ first, last: true })
  }
  return { paragraphs, source, edges }
}

/** the most common value of each style key, weighted by characters */
function commonStyle(runs: RunStyle[]): RunStyle {
  const out: Record<string, unknown> = {}
  for (const k of STYLE_KEYS) {
    const counts = new Map<unknown, number>()
    for (const r of runs)
      counts.set(r[k], (counts.get(r[k]) ?? 0) + Math.max(1, (r as TextRun).text?.length ?? 0))
    out[k] = [...counts].sort((a, b) => b[1] - a[1])[0]![0]
  }
  return out as unknown as RunStyle
}

function textLink(body: TextBody, ctx: SlideContext): ElementLink | undefined {
  const runs = body.paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim())
  const target = runs[0]?.hyperlink
  if (!target) return undefined
  // links on part of the text stay on their runs
  if (!runs.every((r) => r.hyperlink === target)) return undefined
  const slide = /^slide:(\d+)$/.exec(target)
  if (slide) {
    const page = ctx.pageIds[Number(slide[1])]
    return page ? { page } : undefined
  }
  const url = safeLinkUrl(target)
  return url ? { url } : undefined
}

/**
 * A text element for a text body inside `box` (local px). Returns null for a body with
 * no text, unless `empty` (an empty placeholder, which shows its prompt).
 */
export const hasWords = ({ paragraphs }: TextBody): boolean =>
  paragraphs.some((p) => p.runs.some((r) => !r.paraMark && r.text.trim()))

export function textElement(
  body: TextBody,
  layout: RenderTextLayout | undefined,
  box: { x: number; y: number; w: number; h: number },
  ctx: SlideContext,
  name?: string,
  empty = false,
  linkedBox = false,
): TextElement | null {
  if (!empty && !hasWords(body)) return null
  if (body.extrusion3d) note(ctx, 'text.layout', 'approx')
  // WordArt warp: arches, circles and waves draw along their path, envelopes glyph by
  // glyph (approx), the buttons unwarped (approx)
  const warp = body.txWarp && body.txWarp.prst !== 'textNoShape' ? body.txWarp : undefined
  if (warp && (!warpDrawn(warp.prst) || warpGlyphwise(warp.prst))) note(ctx, 'text.warp', 'approx')
  // text direction and columns (schema 3)
  const vertical: TextElement['vertical'] =
    body.vert === 'vert'
      ? 'vert'
      : body.vert === 'vert270'
        ? 'vert270'
        : body.vert
          ? 'stacked'
          : undefined
  const columns = Math.min(16, Math.max(1, Math.round(body.numCol ?? 1)))
  const { paragraphs, source, edges } = textRuns(body, layout, ctx.pageIds)
  const all = paragraphs.flat()
  // links and highlights belong to runs (or the whole element), never to the box's base style
  const { href: _href, highlight: _highlight, textTransform, ...base } = commonStyle(all)
  const p0 = source.find((_, i) => paragraphs[i]!.some((r) => r.text)) ?? source[0]!
  if (all.some((r) => r.fontFamily !== base.fontFamily)) note(ctx, 'text.mixed-fonts', 'info')
  const runs = body.paragraphs.flatMap((p) => p.runs).filter((r) => !r.paraMark && r.text)
  // a box that holds only the slide number (or a date) is that field
  const only = (test: (f: string) => boolean) =>
    runs.length > 0 && runs.every((r) => (r.field && test(r.field)) || !r.text.trim())
  const slideNumber = only((f) => f === 'slidenum')
  const date = !slideNumber && only((f) => f.startsWith('datetime'))
  if (runs.some((r) => r.field) && !slideNumber && !date) note(ctx, 'text.field', 'info')
  if (runs.some((r) => r.rawXml)) note(ctx, 'text.math', 'approx')
  if (runs.some((r) => r.latinFont && r.eaFont && r.latinFont !== r.eaFont))
    note(ctx, 'text.second-font', 'info')

  // the box takes the most common alignment; paragraphs that differ keep their own
  const aligns = new Map<string, number>()
  // without an alignment, not even an inherited one, a text starts at the edge of its direction
  const alignOf = (p: (typeof source)[number]) => p.align ?? (p.rtl ? 'right' : 'left')
  for (const p of source) aligns.set(alignOf(p), (aligns.get(alignOf(p)) ?? 0) + 1)
  const boxAlign = [...aligns].sort((a, b) => b[1] - a[1])[0]![0] as TextElement['align']
  const pt = base.fontSize / 2
  const lineHeight = p0.lineExact
    ? round(p0.lineExact / pt)
    : round((1.2 * (p0.lineHeight ?? 100)) / 100)
  const bullet = p0.bullet?.type
  const listStyle =
    bullet === 'char' || bullet === 'blip' ? 'bullet' : bullet === 'number' ? 'number' : undefined
  // the symbol (a single character), its colour and size; the numbering style and start
  const b = p0.bullet
  const char = bullet === 'char' && b?.char && [...b.char].length === 1 ? b.char : undefined
  const numberStyle = NUMBER_STYLES.includes(b?.numType as NumberStyle)
    ? (b!.numType as NumberStyle)
    : undefined
  const listLook = {
    ...(char && char !== '•' ? { bulletChar: char } : {}),
    ...(b?.color && listStyle ? { bulletColor: css(b.color) } : {}),
    ...(b?.sizePct && b.sizePct !== 100 && listStyle
      ? { bulletSize: Math.min(400, Math.max(25, Math.round(b.sizePct))) }
      : {}),
    ...(bullet === 'number' && numberStyle && numberStyle !== 'arabicPeriod'
      ? { numberStyle }
      : {}),
    ...(bullet === 'number' && b?.startAt && b.startAt > 1 ? { numberStart: b.startAt } : {}),
  }
  if (runs.some((r) => r.cap === 'small')) note(ctx, 'text.small-caps', 'approx')
  // Shrink text on overflow keeps PowerPoint's cached scale (docs/spec/editors.md)
  const shrink = body.autofit === 'shrink'
  const exact = (n: number) => Math.round(n * 1e5) / 1e5
  const fontScale = shrink && body.fontScale && body.fontScale < 1 ? exact(body.fontScale) : 0
  const lnSpcReduction = shrink && body.lnSpcReduction ? exact(body.lnSpcReduction) : 0

  // the box is PowerPoint's; its internal margins pad the text
  const ins = layout?.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const insets = { l: round(ins.l), t: round(ins.t), r: round(ins.r), b: round(ins.b) }
  const padded = insets.l || insets.t || insets.r || insets.b
  // a box that grows with its text has nothing to align; a fixed one keeps its anchor
  const autoHeight = body.autofit === 'resize'
  const anchor = layout?.anchor ?? body.anchor ?? 'top'

  const el = createText({
    x: round(box.x),
    y: round(box.y),
    width: round(Math.max(1, box.w)),
    height: round(Math.max(1, box.h)),
    ...(padded ? { insets } : {}),
    ...(body.wrap === false ? { wrap: false } : {}),
    ...base,
    align: boxAlign,
    lineHeight,
    autoHeight,
    ...(shrink ? { autofit: 'shrink' as const } : {}),
    ...(fontScale ? { fontScale } : {}),
    ...(lnSpcReduction ? { lnSpcReduction } : {}),
    ...(!autoHeight && anchor !== 'top' ? { verticalAlign: anchor } : {}),
    // vertical text and columns fill their box: it keeps its size
    ...(vertical ? { vertical, autoHeight: false } : {}),
    ...(columns > 1
      ? { columns, columnGap: round((body.spcCol ?? 0) / EMU_PER_PX), autoHeight: false }
      : {}),
    ...(listStyle ? { listStyle, ...listLook } : {}),
    ...(textTransform === 'uppercase' ? { textTransform } : {}),
    ...(warp
      ? {
          warp: { preset: warp.prst, ...(warp.adj ? { adj: { ...warp.adj } } : {}) },
          // a warped box's text fills the box
          autoHeight: false,
        }
      : {}),
    ...(name ? { name } : {}),
  })
  // a text outline (WordArt) all the text shares is the box's
  const outline = runs[0]?.outline
  if (
    outline &&
    runs.every((r) => r.outline?.color === outline.color && r.outline.widthEmu === outline.widthEmu)
  ) {
    el.strokeColor = css(outline.color)
    el.strokeWidth = round(outline.widthEmu / EMU_PER_PX)
  } else if (runs.some((r) => r.outline)) note(ctx, 'text.outline', 'approx')
  // a text glow (Text Effects › Glow) all the text shares is the box's; differing ones
  // keep the first (design-styles.md, Text glow)
  const glow = runs.find((r) => r.glow)?.glow
  if (glow) {
    el.glow = { color: css(glow.color), size: round(glow.radius / EMU_PER_PX) }
    if (runs.some((r) => r.glow?.color !== glow.color || r.glow.radius !== glow.radius))
      note(ctx, 'text.glow', 'approx')
  }
  const link = linkedBox ? undefined : textLink(body, ctx)
  if (link) el.link = link
  if (slideNumber) el.field = 'slide-number'
  if (date) el.field = 'date'
  const dateType = date ? runs.find((r) => r.field)?.field : undefined
  if (dateType && DATE_FIELD_TYPE.test(dateType) && dateType !== 'datetime1')
    el.fieldType = dateType
  // each paragraph's own alignment, spacing and level (schema 3); a soft break keeps
  // the spacing on the outer ends of its pptx paragraph
  const spacing = (pts: number | undefined, pct: number | undefined, line: RunStyle[]) => {
    const size = line[0]?.fontSize ?? base.fontSize
    const px = pts ? pts * 2 : pct ? (pct / 100) * 1.2 * size : 0
    return px > 0 ? round(px) : undefined
  }
  const listLines = layout?.lines.filter((l) => l.paraStart)
  const hasMarkers = body.paragraphs.some((p) => p.bullet && p.bullet.type !== 'none')
  el.paragraphs = paragraphs.map((line, i) => {
    const p = source[i]!
    const { first, last } = edges[i]!
    const before = first ? spacing(p.spaceBefore, p.spaceBeforePct, line) : undefined
    const after = last ? spacing(p.spaceAfter, p.spaceAfterPct, line) : undefined
    const laid = listLines?.[body.paragraphs.indexOf(p)]
    const glyph = first ? laid?.runs.find((r) => r.isBullet) : undefined
    // Wingdings' check code has no glyph in ordinary fonts; keep its Unicode equivalent.
    const check = glyph?.fontFamily === 'Wingdings' && glyph.text === '\uf0fc'
    // where the layout put a centred, right-aligned or right-to-left line is not its indent:
    // take the paragraph's own (docs/spec/pptx-mapping.md, SmartArt)
    const aligned = !p.rtl && (!p.align || p.align === 'left' || p.align === 'justify')
    const marL = (p.marL ?? 0) / EMU_PER_PX
    const at = {
      x: round(aligned ? (glyph?.x ?? 0) : Math.max(0, marL + (p.indent ?? 0) / EMU_PER_PX)),
      indent: round(aligned ? (laid?.runs.find((r) => !r.isBullet)?.x ?? 0) : marL),
    }
    const marker =
      hasMarkers && laid
        ? {
            text: check ? '✓' : (glyph?.text ?? ''),
            fontFamily: check
              ? base.fontFamily
              : p.bullet?.font && !p.bullet.font.startsWith('+')
                ? p.bullet.font
                : (glyph?.fontFamily ?? base.fontFamily),
            fontSize: (glyph?.fontSizePx ?? base.fontSize) / (layout?.fontScale ?? 1),
            color: css(glyph?.color ?? base.color),
            ...at,
            width: round(glyph?.widthPx ?? 0),
            height: round(glyph?.ascentPx ?? 0),
            ...(glyph?.image ? { image: glyph.image } : {}),
            // the line after a soft break has no marker and keeps the count
            ...(first ? {} : { soft: true }),
            // a number keeps its scheme and start: it is counted again where it draws
            ...(glyph?.numType ? { numType: glyph.numType } : {}),
            ...(glyph?.numType && glyph.startAt && glyph.startAt > 1
              ? { startAt: glyph.startAt }
              : {}),
          }
        : undefined
    return {
      ...(empty ? { inherited: inheritedStyle(p, base.fontFamily) } : {}),
      ...(marker ? { marker } : {}),
      align: alignOf(p),
      ...(before ? { spaceBefore: before } : {}),
      ...(after ? { spaceAfter: after } : {}),
      ...(p.level ? { level: Math.min(8, p.level) } : {}),
      ...(p.rtl ? { rtl: true } : {}),
      runs: line.map(({ href, ...r }) => (href && !link ? { ...r, href } : r)),
    }
  })
  el.text = paragraphs.map((line) => line.map((r) => r.text).join('')).join('\n')
  normalizeText(el)
  if (empty)
    el.paragraphs!.forEach((para, i) => {
      const own = source[i]!.pPrExplicit
      const values = para.inherited!
      if (!own?.align) values.align = para.align ?? el.align
      if (!own?.spcBef && edges[i]!.first) values.spaceBefore = para.spaceBefore ?? 0
      if (!own?.spcAft && edges[i]!.last) values.spaceAfter = para.spaceAfter ?? 0
      if (!own?.lnSpc) values.lineHeight = el.lineHeight
      if (!own?.bullet && !own?.marL && !own?.indent) values.marker = para.marker ?? null
    })
  return el
}

// ── nodes ───────────────────────────────────────────────────────────────
