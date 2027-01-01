// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { DocGrid, NoteSeparator } from '@gladoffice/docx-engine'
import { type FontMetricsProvider, lineHeightFactor, computeLineHeight } from './font-metrics'
import { DEFAULT_FONT_FAMILY, computeLineMetrics } from './simulate'

/** reserved height for the footnote separator line (px) */
export const FOOTNOTE_SEPARATOR_H = 16

/**
 * Header/footer part height estimate (px): per-paragraph line-box model. Capacity
 * input for body push-down (body top = max(marginTop, headerDist + header height)).
 */
interface HfLineSpacingLike {
  lineRule?: 'auto' | 'atLeast' | 'exact'
  lineRawTwips?: number
  lineSpacing?: number
  spaceBefore?: number
  spaceAfter?: number
}

interface HfRunLike {
  text: string
  font?: string
  sizeHalfPoints?: number
  bold?: boolean
  italic?: boolean
  /** inline image on a layout-table cell run; its height joins the line box */
  image?: { heightPx?: number }
}

/** header push-down geometry of a section (twips → px) for estimateHfHeight's geom param */
export function hfHeaderGeom(set: { marginTop: number; headerDist?: number }): {
  marginTopPx: number
  headerDistPx: number
} {
  const toPx = (twips: number) => (twips / 1440) * 96
  return { marginTopPx: toPx(set.marginTop), headerDistPx: toPx(set.headerDist ?? 720) }
}

export function estimateHfHeight(
  part:
    | {
        text: string
        paras?: Array<{
          runs: HfRunLike[]
          /** layout-table row: per-cell paragraph stacks (row height = tallest cell) */
          cells?: Array<{ paras: HfRunLike[][]; paraProps?: Array<HfLineSpacingLike | undefined> }>
          /** declared w:trHeight (twips): floors the row, or fixes it under hRule exact */
          row?: { heightTwips?: number; heightRule?: 'atLeast' | 'exact' }
          /** floating-textbox content: drawn at the anchor, no strip flow height */
          boxAnchored?: boolean
          lineRule?: 'auto' | 'atLeast' | 'exact'
          lineRawTwips?: number
          lineSpacing?: number
          spaceBefore?: number
          spaceAfter?: number
          /** w:ind (twips): narrows the wrap width of a stacked paragraph */
          indentLeft?: number
          indentRight?: number
          /** blank paragraph: the mark's (or style's) size and face size its line */
          emptyRunSizeHalfPoints?: number
          emptyRunFontFamily?: string
        }>
      }
    | null
    | undefined,
  contentWidthPx: number,
  /** images in the part (logos): non-floating ones count as one line of height (same as the display layer) */
  images?: Array<{
    heightPx?: number
    floating?: boolean
    behind?: boolean
    wrap?: 'none' | 'square' | 'tight' | 'through' | 'topBottom'
    posYPx?: number
    posVRel?: 'page' | 'margin' | 'paragraph' | 'topMargin' | 'bottomMargin'
    widthPx?: number
    posXPx?: number
    posHRel?: 'page' | 'margin' | 'leftMargin' | 'rightMargin'
  }> | null,
  /** header geometry (px): pass for headers so wrapped anchored images push the body below their bottom edge (Word); watermarks (wrapNone/behindDoc) still reserve nothing */
  geom?: { marginTopPx: number; headerDistPx: number },
): number {
  const inlineImages = (images ?? []).filter((im) => !im.floating && im.heightPx)
  const imagesHeight =
    inlineImages.length > 0 ? Math.max(...inlineImages.map((im) => im.heightPx!)) : 0
  let anchoredPx = 0
  if (geom) {
    for (const im of images ?? []) {
      if (!im.floating || im.behind || !im.heightPx) continue
      if (!im.wrap || im.wrap === 'none') continue
      if (im.posYPx == null || !im.posVRel || im.posVRel === 'bottomMargin') continue
      // no line of the body has to make room for one wholly beside the column
      if (im.posHRel === 'margin' && im.posXPx != null && im.wrap !== 'topBottom')
        if (im.posXPx >= contentWidthPx || im.posXPx + (im.widthPx ?? 0) <= 0) continue
      // bottom edge in page coordinates; the anchor paragraph sits at the header strip top
      const bottom =
        im.posVRel === 'page' || im.posVRel === 'topMargin'
          ? im.posYPx + im.heightPx
          : im.posVRel === 'margin'
            ? geom.marginTopPx + im.posYPx + im.heightPx
            : geom.headerDistPx + im.posYPx + im.heightPx
      // effectiveTopPx adds headerDist back: dist + this = the image bottom
      anchoredPx = Math.max(anchoredPx, bottom - geom.headerDistPx)
    }
  }
  if (!part) return Math.max(imagesHeight, anchoredPx)
  type HfPara = NonNullable<typeof part.paras>[number]
  const paras: HfPara[] = part.paras?.length
    ? part.paras
    : part.text.trim()
      ? part.text.split('\n').map((t) => ({ runs: [{ text: t }] }))
      : []
  const lineH = (runs: HfRunLike[], rich?: HfLineSpacingLike, availWidthPx = contentWidthPx) =>
    computeLineMetrics({
      runs: runs.map((r) => ({
        text: r.text,
        ...(r.font ? { fontFamily: r.font } : {}),
        ...(r.sizeHalfPoints ? { sizeHalfPoints: r.sizeHalfPoints } : {}),
        ...(r.bold ? { bold: true } : {}),
        ...(r.italic ? { italic: true } : {}),
      })),
      availWidthPx,
      ...(rich?.lineRule ? { lineRule: rich.lineRule } : {}),
      ...(rich?.lineRawTwips
        ? { lineRawTwips: rich.lineRawTwips }
        : rich?.lineSpacing
          ? { lineRule: 'auto' as const, lineRawTwips: rich.lineSpacing * 240 }
          : {}),
      ...(rich?.spaceBefore ? { spaceBefore: rich.spaceBefore } : {}),
      ...(rich?.spaceAfter ? { spaceAfter: rich.spaceAfter } : {}),
      defaultFontSizePt: 10.5,
      isEmpty: runs.every((r) => !r.text.trim()),
    }).totalHeight
  let height = 0
  for (const p of paras) {
    if (p.boxAnchored) continue
    if (p.cells?.length) {
      // table row: the tallest cell's paragraph stack sets the row height;
      // a cell-run image (logo) grows its line box like the display layer
      const declared = (p.row?.heightTwips ?? 0) / 15
      if (declared > 0 && p.row?.heightRule === 'exact') {
        height += declared
        continue
      }
      height += Math.max(
        declared,
        ...p.cells.map((c) =>
          (c.paras.length > 0 ? c.paras : [[]]).reduce((s, runs, k) => {
            const imgH = Math.max(0, ...runs.map((r) => r.image?.heightPx ?? 0))
            return s + Math.max(lineH(runs, c.paraProps?.[k]), imgH)
          }, 0),
        ),
      )
      continue
    }
    const indentPx = ((p.indentLeft ?? 0) + (p.indentRight ?? 0)) / 15
    const runs =
      p.runs.length === 0 && p.emptyRunSizeHalfPoints
        ? [{ text: '', sizeHalfPoints: p.emptyRunSizeHalfPoints, font: p.emptyRunFontFamily }]
        : p.runs
    // a picture line (parse.ts, picture-only paragraphs) is as tall as its tallest picture
    const imgH = Math.max(0, ...p.runs.map((r) => r.image?.heightPx ?? 0))
    height += Math.max(lineH(runs, p, Math.max(1, contentWidthPx - indentPx)), imgH)
  }
  return Math.max(height + imagesHeight, anchoredPx)
}

/**
 * Footnote entry height estimate (10pt small text, content width narrowed 40px to approximate Word's footnote layout).
 * The referencing page reserves bottom space accordingly (same model as the parity runner).
 * The 40px narrowing is wider than the renderer's sup-number prefix, so wrap
 * mismatches err toward over-reserving (never clipping).
 */
export interface NoteStyleOpts {
  sizeHalfPoints?: number
  fontFamily?: string
  lineRule?: 'auto' | 'atLeast' | 'exact'
  lineRawTwips?: number
  spaceBeforeTwips?: number
  spaceAfterTwips?: number
  /** paragraph indents (twips; hanging = negative first line) */
  indentLeftTwips?: number
  indentFirstLineTwips?: number
}

interface NoteStyleSource {
  styles?: Map<
    string,
    {
      name?: string
      display?: {
        sizeHalfPoints?: number
        font?: string
        lineRule?: 'auto' | 'atLeast' | 'exact'
        lineRawTwips?: number
        spaceBeforeTwips?: number
        spaceAfterTwips?: number
        indentLeftTwips?: number
        indentFirstLineTwips?: number
      }
    }
  >
  docDefaults?: {
    sizeHalfPoints?: number
    asciiFont?: string
    lineRule?: 'auto' | 'atLeast' | 'exact'
    lineRawTwips?: number
    spaceBeforeTwips?: number
    spaceAfterTwips?: number
  }
}

/**
 * Effective paragraph metrics for a footnote/endnote entry: the note's own
 * w:pStyle chain when it references one, else Normal/docDefaults. Word only
 * applies a footnote style to note paragraphs that reference it — prod docs
 * exist where the FootnoteText style (10pt) is defined but 216/217 note
 * paragraphs carry no pStyle and render with Normal metrics (12pt, line 276).
 * A style chain without a font takes the document default font, and a direct
 * w:ind wins per attribute over the style's (docs-word-fidelity.md, section 5).
 */
export function resolveNoteStyle(
  parsed: NoteStyleSource,
  styleId?: string,
  direct?: {
    beforeTwips?: number
    afterTwips?: number
    lineRule?: 'auto' | 'atLeast' | 'exact'
    lineRawTwips?: number
  },
  directIndent?: { leftTwips?: number; firstLineTwips?: number },
): NoteStyleOpts {
  const style = (styleId ? parsed.styles?.get(styleId) : undefined) ?? parsed.styles?.get('Normal')
  const d = style?.display
  const dd = parsed.docDefaults
  // the line rule travels as a pair: a direct w:spacing w:line wins whole
  const lineRule = direct?.lineRawTwips ? direct.lineRule : (d?.lineRule ?? dd?.lineRule)
  const lineRawTwips = direct?.lineRawTwips ?? d?.lineRawTwips ?? dd?.lineRawTwips
  const font = d?.font ?? dd?.asciiFont
  const indentLeftTwips = directIndent?.leftTwips ?? d?.indentLeftTwips
  const indentFirstLineTwips = directIndent?.firstLineTwips ?? d?.indentFirstLineTwips
  return {
    sizeHalfPoints: d?.sizeHalfPoints ?? dd?.sizeHalfPoints ?? 20,
    ...(font ? { fontFamily: font } : {}),
    ...(lineRule ? { lineRule } : {}),
    ...(lineRawTwips ? { lineRawTwips } : {}),
    spaceBeforeTwips: direct?.beforeTwips ?? d?.spaceBeforeTwips ?? dd?.spaceBeforeTwips ?? 0,
    spaceAfterTwips: direct?.afterTwips ?? d?.spaceAfterTwips ?? dd?.spaceAfterTwips ?? 0,
    ...(indentLeftTwips ? { indentLeftTwips } : {}),
    ...(indentFirstLineTwips ? { indentFirstLineTwips } : {}),
  }
}

/** display run of a note entry (the NoteRun subset the height model reads) */
export interface NoteRunMetrics {
  text: string
  sizeHalfPoints?: number
  bold?: boolean
  italic?: boolean
  /** direct Latin font of the run */
  fontAscii?: string
  /** hidden text takes no room */
  hidden?: true
}

/**
 * Note-level font/size owed to the entry's own runs: Word sizes the line boxes
 * from the runs, so a 9pt Times note under a 10pt Calibri style chain must
 * reserve Times 9pt lines. First paragraph only; the leading text run's font,
 * the paragraph's largest run size.
 */
export function noteRunStyle(
  richParas: NoteRunMetrics[][] | undefined,
): Pick<NoteStyleOpts, 'fontFamily' | 'sizeHalfPoints'> {
  const runs = richParas?.[0]?.filter((r) => r.text.trim() && !r.hidden) ?? []
  if (runs.length === 0) return {}
  const font = runs.find((r) => r.fontAscii)?.fontAscii
  const size = Math.max(0, ...runs.map((r) => r.sizeHalfPoints ?? 0))
  return {
    ...(font ? { fontFamily: font } : {}),
    ...(size > 0 ? { sizeHalfPoints: size } : {}),
  }
}

export function estimateFootnoteHeight(
  footnoteText: string,
  contentWidthPx: number,
  docGrid: DocGrid | undefined,
  metrics?: FontMetricsProvider,
  style?: NoteStyleOpts,
  richParas?: NoteRunMetrics[][],
): number {
  const paras: NoteRunMetrics[][] =
    richParas && richParas.length > 0
      ? richParas
      : footnoteText.split('\n').map((t) => [{ text: t }])
  let total = 0
  for (const runs of paras) {
    const nonEmpty = runs
      .filter((r) => r.text && !r.hidden)
      .map(({ fontAscii, ...r }) => (fontAscii ? { ...r, fontFamily: fontAscii } : r))
    total += computeLineMetrics({
      runs: nonEmpty,
      availWidthPx: contentWidthPx - 40 - Math.max(0, (style?.indentLeftTwips ?? 0) / 15),
      docGrid,
      defaultFontSizePt: style?.sizeHalfPoints ? style.sizeHalfPoints / 2 : 10,
      ...(style?.fontFamily ? { defaultFontFamily: style.fontFamily } : {}),
      ...(style?.lineRule ? { lineRule: style.lineRule } : {}),
      ...(style?.lineRawTwips ? { lineRawTwips: style.lineRawTwips } : {}),
      ...(style?.spaceBeforeTwips ? { spaceBefore: style.spaceBeforeTwips } : {}),
      ...(style?.spaceAfterTwips ? { spaceAfter: style.spaceAfterTwips } : {}),
      ...(metrics ? { metrics } : {}),
      isEmpty: nonEmpty.every((r) => !r.text.trim()),
    }).totalHeight
  }
  return total
}

/**
 * Line height (px) of one note entry under the estimate model (note style
 * resolved like estimateFootnoteHeight, docGrid-snapped). The note renderers
 * set this as the entry's CSS line-height so estimate, reservation, and
 * rendering share one line-box truth.
 */
export function noteLineHeightPx(
  docGrid: DocGrid | undefined,
  style?: NoteStyleOpts,
  /** East Asian line factor of a note holding CJK text: Word takes the tallest font in the line */
  eaFactor = 0,
): number {
  const sizePt = style?.sizeHalfPoints ? style.sizeHalfPoints / 2 : 10
  const factor = Math.max(lineHeightFactor(style?.fontFamily ?? DEFAULT_FONT_FAMILY), eaFactor)
  const naturalH = sizePt * (96 / 72) * factor
  return computeLineHeight(naturalH, style?.lineRule, style?.lineRawTwips, docGrid)
}

/**
 * Height (px) of the footnote separator: Word reserves each paragraph in its own
 * style (Normal when it names none) with its spacing, above the notes of every page.
 * Undefined when the document declares no separator (FOOTNOTE_SEPARATOR_H applies).
 */
export function noteSeparatorPx(
  parsed: NoteStyleSource & { footnoteSeparator?: NoteSeparator },
  docGrid: DocGrid | undefined,
): number | undefined {
  const sep = parsed.footnoteSeparator
  if (!sep?.length) return undefined
  let height = 0
  for (const p of sep) {
    const style = resolveNoteStyle(parsed, p.styleId, p.spacing)
    const line = noteLineHeightPx(docGrid, style)
    height += (style.spaceBeforeTwips! + style.spaceAfterTwips!) / 15
    for (const picture of p.pictureHeights) height += Math.max(line, picture)
  }
  return height
}

/** noteLineHeightPx of the default (styleless, 10pt) note model */
export function footnoteLineHeightPx(docGrid: DocGrid | undefined): number {
  return noteLineHeightPx(docGrid)
}
