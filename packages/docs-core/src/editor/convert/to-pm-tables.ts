// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type {
  ParaFormat,
  Run,
  SectionInfo,
  TableCell,
  TableModel,
  TableParagraph,
} from '@gladoffice/docx-engine'
import { canvasMetrics, maxWordWidthPx, type FontMetricsProvider } from '../../line-metrics'
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import { borderDrawnPx, borderTotalPt } from '../border-metrics'
import type { PmDocOptions, RunDefaults } from '../convert'

/** Word lays out RTL-script / run-rtl paragraphs with an RTL base direction even
 * without w:bidi (HTML-converted docs omit it). The first strong character wins
 * (dir=auto semantics); run w:rtl only decides weak-only text. Render-only: never
 * written back, and never subject to the explicit-bidi jc left/right swap. */
export function inferredBidi(format: ParaFormat | undefined, runs: Run[] | undefined): boolean {
  if (format?.bidi || !runs?.length) return false
  const strong = firstStrongDir(runs.map((r) => r.text).join(''))
  if (strong) return strong === 'rtl'
  return runs.some((r) => r.rtl)
}

export function formatAttrs(format: ParaFormat | undefined, runs?: Run[]): Record<string, unknown> {
  return {
    align: format?.align ?? null,
    lineSpacing: format?.lineSpacing ?? null,
    lineRule: format?.lineRule ?? null,
    lineRawTwips: format?.lineRawTwips ?? null,
    indentLeft: format?.indentLeft ?? null,
    indentRight: format?.indentRight ?? null,
    indentFirstLine: format?.indentFirstLine ?? null,
    spaceBefore: format?.spaceBefore ?? null,
    spaceAfter: format?.spaceAfter ?? null,
    spaceBeforeAuto: format?.spaceBeforeAuto ?? null,
    spaceAfterAuto: format?.spaceAfterAuto ?? null,
    contextualSpacing: format?.contextualSpacing ?? null,
    keepNext: format?.keepNext ?? null,
    keepLines: format?.keepLines ?? null,
    widowControl: format?.widowControl ?? null,
    suppressLineNumbers: format?.suppressLineNumbers ?? null,
    pageBreakBefore: format?.pageBreakBefore ?? false,
    shadingFill: format?.shadingFill ?? null,
    shadingDisplay: format?.shadingDisplay ?? null,
    shadingClear: format?.shadingClear ?? null,
    borderReset: format?.borderReset ?? null,
    borders: format?.borders ?? null,
    borderLines: format?.borderLines ? JSON.stringify(format.borderLines) : null,
    tabStops: format?.tabStops ? JSON.stringify(format.tabStops) : null,
    dropCap: format?.dropCap ? JSON.stringify(format.dropCap) : null,
    frame: format?.frame ? JSON.stringify(format.frame) : null,
    textDirection: format?.textDirection ?? null,
    bidi: format?.bidi ?? false,
    bidiInferred: inferredBidi(format, runs),
    autoSpace: format?.autoSpace ?? null,
    wordWrap: format?.wordWrap ?? null,
    overflowPunct: format?.overflowPunct ?? null,
    eaLang: format?.eastAsiaLang ?? null,
    snapToGrid: format?.snapToGrid ?? null,
    emptyRunSize: format?.emptyRunSizeHalfPoints ?? null,
    emptyRunFont: format?.emptyRunFontFamily ?? null,
    markSize: format?.markSizeHalfPoints ?? null,
    markLook: markLook(format),
  }
}

function markLook({ markBold, markItalic, markColor }: ParaFormat = {}): string | null {
  const json = JSON.stringify({ bold: markBold, italic: markItalic, color: markColor })
  return json === '{}' ? null : json
}

/** Effective row-height ceiling: one page of section content (Word truncates taller rows within the page) */
export function sectionRowCapTwips(
  sections: SectionInfo[] | undefined,
  docxIndex: number | null,
): number | null {
  if (!sections?.length || docxIndex == null) return null
  const sec =
    sections.find((s) => docxIndex >= s.firstBlockIndex && docxIndex <= s.lastBlockIndex) ??
    sections[sections.length - 1]
  const cap = sec.settings.pageHeight - sec.settings.marginTop - sec.settings.marginBottom
  return cap > 0 ? cap : null
}

/** table width budget: Word fixed layout lets over-wide tables overflow the
 * text column — left-aligned ones spill right up to the paper edge (avail =
 * left page margin to the paper's right edge), centered ones spill both
 * margins symmetrically (paper = full page width, the hard compression cap);
 * fit = text column width, the target autofit growth is reclaimed back to */
export interface TableWidthBudget {
  avail: number
  fit: number
  paper: number
}
export function sectionWidthBudget(
  sections: SectionInfo[] | undefined,
  docxIndex: number | null,
): TableWidthBudget | null {
  if (!sections?.length || docxIndex == null) return null
  const sec =
    sections.find((s) => docxIndex >= s.firstBlockIndex && docxIndex <= s.lastBlockIndex) ??
    sections[sections.length - 1]
  const paper = sec.settings.pageWidth
  const avail = paper - sec.settings.marginLeft
  if (avail <= 0) return null
  const fit = avail - sec.settings.marginRight
  return { avail, fit: fit > 0 ? fit : avail, paper }
}

/** centered tables spill both margins, so their growth bound is the paper width */
export function budgetAvail(model: TableModel, budget: TableWidthBudget): number {
  return model.align === 'center' ? budget.paper : budget.avail
}

/** Cap declared row heights (incl. nested tables); returns the input model when nothing exceeds the cap */
export function capTableRowHeights(model: TableModel, capTwips: number): TableModel {
  let changed = false
  const rowHeightsTwips = model.rowHeightsTwips?.map((h) => {
    if (h != null && h > capTwips) {
      changed = true
      return capTwips
    }
    return h
  })
  const rows = model.rows.map((row) =>
    row.map((cell) => {
      if (!cell.nestedTables?.length) return cell
      const nested = cell.nestedTables.map((nt) => capTableRowHeights(nt, capTwips))
      if (nested.every((nt, i) => nt === cell.nestedTables![i])) return cell
      changed = true
      return { ...cell, nestedTables: nested }
    }),
  )
  return changed ? { ...model, rows, rowHeightsTwips } : model
}

const DEFAULT_CELL_MAR = 108
/** compression floor for real columns (24px); sliver grid slots below it keep their width */
const MIN_COL_TWIPS = 360

function tableIndentTwips(model: TableModel): number {
  return model.align !== 'center' && model.align !== 'right' && (model.indentTwips ?? 0) > 0
    ? model.indentTwips!
    : 0
}

/** nested tables are bounded by their cell's content width (grid slice minus
 * side padding); without a usable grid the outer budget still bounds them */
function mapNestedTables(
  model: TableModel,
  widths: number[] | undefined,
  budget: number,
  transform: (nt: TableModel, availTwips: number) => TableModel,
): { rows: TableModel['rows']; changed: boolean } {
  let changed = false
  const rows = model.rows.map((row) => {
    let column = 0
    let cellChanged = false
    const cells = row.map((cell) => {
      const start = column
      const span = cell.colSpan ?? 1
      column += span
      if (!cell.nestedTables?.length) return cell
      const cols = widths?.slice(start, start + span) ?? []
      const mar = cell.cellMarTwips ?? model.cellMarTwips
      const pad = (mar?.left ?? DEFAULT_CELL_MAR) + (mar?.right ?? DEFAULT_CELL_MAR)
      const cellWidth = cols.length === span ? cols.reduce((a, b) => a + b, 0) - pad : budget
      if (cellWidth <= 0) return cell
      const nested = cell.nestedTables.map((nt) => transform(nt, cellWidth))
      if (nested.every((nt, i) => nt === cell.nestedTables![i])) return cell
      cellChanged = true
      return { ...cell, nestedTables: nested }
    })
    if (!cellChanged) return row
    changed = true
    return cells
  })
  return { rows, changed }
}

function withColWidths(
  model: TableModel,
  rows: TableModel['rows'],
  widths: number[] | undefined,
): TableModel {
  if (!widths) return { ...model, rows }
  const total = widths.reduce((a, b) => a + b, 0)
  return {
    ...model,
    rows,
    colWidthsTwips: widths,
    ...(total > 0 ? { colWidthsPct: widths.map((w) => (w / total) * 100) } : {}),
  }
}

/**
 * Last-resort display clamp for grids wider than the hard cap (the paper width
 * for top-level tables, the cell content width for nested ones — Word lets
 * over-wide tables spill into the page margins, clipped at the paper, so
 * merely exceeding the text column must not narrow columns and wrap their
 * text onto extra lines). The cut comes proportionally out of the surplus
 * over each column's min-content, so a garbage gridCol absorbs it while real
 * columns keep their words unbroken. Fixed table layout grows past
 * width/max-width to the sum of absolute column widths, so an unclamped
 * garbage gridCol pushes content megapixels off page. Display-only like
 * capTableRowHeights: untouched tables still save their original bytes, and
 * structural rebuilds already regenerate the grid from these display widths
 * (same as user column resizes, which are clamped too).
 */
export function clampTableColWidths(
  model: TableModel,
  capTwips: number,
  metrics: FontMetricsProvider | null = canvasMetrics(),
): TableModel {
  const budget = capTwips - tableIndentTwips(model)
  let widths = model.colWidthsTwips
  let widthsChanged = false
  if (widths && budget > 0 && widths.reduce((a, b) => a + b, 0) > budget) {
    const mins = minContentColTwips(model, widths.length, metrics).map((m, i) =>
      Math.min(Math.max(m, MIN_COL_TWIPS), budget, widths![i]),
    )
    const overflow = widths.reduce((a, b) => a + b, 0) - budget
    const surplus = widths.map((w, i) => w - mins[i])
    const totalSurplus = surplus.reduce((a, b) => a + b, 0)
    if (totalSurplus > 0) {
      const take = Math.min(overflow, totalSurplus)
      widths = widths.map((w, i) => w - Math.round((surplus[i] / totalSurplus) * take))
    }
    // min-contents alone can exceed the cap: compress proportionally
    const sum = widths.reduce((a, b) => a + b, 0)
    if (sum > budget) {
      const scale = budget / sum
      widths = widths.map((w) => Math.max(1, Math.round(w * scale)))
    }
    widthsChanged = true
  }
  const { rows, changed: rowsChanged } = mapNestedTables(model, widths, budget, (nt, cap) =>
    clampTableColWidths(nt, cap, metrics),
  )
  if (!widthsChanged && !rowsChanged) return model
  return withColWidths(model, rows, widthsChanged ? widths : undefined)
}

/**
 * Browser fallback faces run wider than the 0.52em heuristic average (Arial /
 * Helvetica digits and most lowercase advance 0.556em, +7%); an under-floored
 * column re-shatters the very word the floor exists for (RFP sample: two-digit
 * row numbers broke one digit per line; Word grants that column ~11% over the
 * estimate). Measured widths only need rounding headroom.
 */
const MIN_CONTENT_SLACK = 1.08
const MEASURED_SLACK = 1.02
/** collapsed half-borders plus px rounding eat ~1px per side of the measured word (CI cap tables shattered "Board") */
const MEASURED_EDGE_PX = 2

/** per grid column (twips): widest unbreakable word in single-span cells, plus side
 * padding; `bare` drops the slack (a grid Word laid out already holds its words) */
function minContentColTwips(
  model: TableModel,
  colCount: number,
  metrics: FontMetricsProvider | null,
  bare = false,
  defaults?: RunDefaults,
): number[] {
  const slack = bare ? 1 : metrics ? MEASURED_SLACK : MIN_CONTENT_SLACK
  const mins = new Array<number>(colCount).fill(0)
  for (const row of model.rows) {
    let column = 0
    for (const cell of row) {
      const start = column
      column += cell.colSpan ?? 1
      if ((cell.colSpan ?? 1) !== 1 || start >= colCount) continue
      // merged-away and vertical-text cells don't demand word width
      if (cell.vMerge === 'continue' || cell.textDirection) continue
      const mar = cell.cellMarTwips ?? model.cellMarTwips
      const pad = (mar?.left ?? DEFAULT_CELL_MAR) + (mar?.right ?? DEFAULT_CELL_MAR)
      for (const nt of cell.nestedTables ?? []) {
        const ntMin = nestedTableMinTwips(nt, metrics, defaults)
        if (ntMin > 0) mins[start] = Math.max(mins[start], ntMin + pad)
      }
      let wordPx = cellMaxWordPx(cell, metrics, defaults)
      if (wordPx <= 0) continue
      if (metrics && !bare) wordPx += MEASURED_EDGE_PX
      mins[start] = Math.max(mins[start], Math.ceil(wordPx * slack * 15) + pad)
    }
  }
  return mins
}

/** the autofit reclaim pass never compresses a column below its min-content
 * or MIN_COL_TWIPS; sliver slots already under that keep their width */
function reclaimFloorTwips(width: number, minContent: number): number {
  return Math.max(minContent, Math.min(width, MIN_COL_TWIPS))
}

/** w:tblCellSpacing: the table spans its w:tblGrid and the (n + 1) gaps of 2s come
 * out of the columns as 2s each plus s more on the two outer ones (Word-saved grids:
 * 45/30/30/45 for s = 15, 60 for a single column) */
export function cellSpacingGridSharesTwips(colCount: number, spacingTwips: number): number[] {
  const n = Math.max(1, colCount)
  return Array.from(
    { length: n },
    (_, i) => 2 * spacingTwips + (i === 0 ? spacingTwips : 0) + (i === n - 1 ? spacingTwips : 0),
  )
}

/** side cell margins of a table's own cells (twips) */
function sideMarginTwips(model: TableModel): number {
  const mar = model.cellMarTwips
  return (mar?.left ?? DEFAULT_CELL_MAR) + (mar?.right ?? DEFAULT_CELL_MAR)
}

/** narrowest width a nested table can take inside its cell: fixed grids keep
 * their declared width, pct tables follow the cell, autofit ones shrink to
 * every column's min-content (an empty cell keeps its side margins). Word
 * straddles the outer vertical borders, so the box is half a border wider on
 * each side (a regression sample: eight nesting levels, each parent column
 * = nested grid + 216 + 10 twips for sz 4 borders). */
function nestedTableMinTwips(
  nt: TableModel,
  metrics: FontMetricsProvider | null,
  defaults?: RunDefaults,
): number {
  const widths = nt.colWidthsTwips
  if (!widths?.length || nt.widthPct) return 0
  const indent = tableIndentTwips(nt)
  const border = ((borderTotalPt(nt.borders?.left) + borderTotalPt(nt.borders?.right)) / 2) * 20
  if (nt.fixedLayout) return widths.reduce((a, b) => a + b, 0) + indent + border
  const mins = minContentColTwips(nt, widths.length, metrics, false, defaults)
  return (
    mins.reduce((sum, m, i) => sum + nestedFloorTwips(widths[i], m, sideMarginTwips(nt)), 0) +
    indent +
    border
  )
}

/** a nested table over its cell width shrinks each column to its min-content;
 * an empty column keeps its side margins (Word: tcW 360/360 holding a nested
 * table and "8" in a 544-twip cell -> 222/328), sliver grid slots keep their width */
function nestedFloorTwips(width: number, minContent: number, sideMar: number): number {
  return Math.max(minContent, Math.min(width, sideMar))
}

/** paragraph indent inside a cell eats line width like the word itself does;
 * list fallbacks mirror the .doc-li per-level CSS defaults (0.55in + 0.3in/level) */
function paraIndentPx(para: TableParagraph): number {
  const leftTw = para.indentLeft ?? (para.list ? 792 + 432 * (para.list.ilvl || 0) : 0)
  const firstTw = Math.max(para.indentFirstLine ?? 0, 0)
  return Math.max(leftTw + firstTw, 0) / 15
}

function cellMaxWordPx(
  cell: TableCell,
  metrics: FontMetricsProvider | null,
  defaults?: RunDefaults,
  /** w:noWrap: the widest whole line instead of the widest word */
  noBreak = false,
): number {
  const measure = (runs: Parameters<typeof maxWordWidthPx>[0]) =>
    maxWordWidthPx(runs, metrics ?? undefined, 200, noBreak)
  let max = 0
  if (cell.richParas?.length) {
    for (const para of cell.richParas) {
      const runs: Parameters<typeof maxWordWidthPx>[0] = []
      // runs inherit their paragraph style before the document defaults
      const st = para.styleId ? defaults?.paraStyles?.get(para.styleId) : undefined
      for (const r of para.runs) {
        if (!r.text) continue
        // Latin words render in the ascii slot; `font` may be the East Asian face
        const family = r.fontAscii ?? r.font ?? st?.fontAscii ?? st?.font ?? defaults?.font
        const size = r.sizeHalfPoints ?? st?.sizeHalfPoints ?? defaults?.sizeHalfPoints
        const bold = r.bold ?? st?.bold
        const italic = r.italic ?? st?.italic
        runs.push({
          text: r.text,
          ...(family ? { fontFamily: family } : {}),
          ...(size ? { sizeHalfPoints: size } : {}),
          ...(bold ? { bold: true } : {}),
          ...(italic ? { italic: true } : {}),
        })
      }
      if (!runs.length) continue
      max = Math.max(max, measure(runs) + paraIndentPx(para))
    }
  } else {
    for (const text of cell.paras) {
      if (!text) continue
      max = Math.max(
        max,
        measure([
          {
            text,
            ...(cell.bold ? { bold: true } : {}),
            ...(defaults?.font ? { fontFamily: defaults.font } : {}),
            ...(defaults?.sizeHalfPoints ? { sizeHalfPoints: defaults.sizeHalfPoints } : {}),
          },
        ]),
      )
    }
  }
  return max
}

/**
 * Word autofit (tblW auto/absent, no fixed tblLayout): a column grows to its
 * min-content — the widest unbreakable word — so narrow declared widths don't
 * shatter words char by char (heuristic estimate, see maxWordWidthPx). Growth
 * past the fit width, like a declared total already past it, is reclaimed
 * proportionally from columns with surplus over their own min-content; any
 * remainder spills and is bounded by clampTableColWidths. Display-only, like
 * the clamp.
 */
export function expandAutofitColWidths(
  model: TableModel,
  availTwips: number,
  fitTwips: number = availTwips,
  metrics: FontMetricsProvider | null = canvasMetrics(),
  nested = false,
  legacy = false,
  defaults?: RunDefaults,
): TableModel {
  const indent = tableIndentTwips(model)
  const budget = availTwips - indent
  let widths = model.colWidthsTwips
  let widthsChanged = false
  // a dxa tblW is only a preferred width: without w:tblLayout fixed Word still
  // grows a column to its widest unbreakable word and reclaims the growth from
  // the other columns' surplus, keeping the declared total (measured: a long
  // merge-field token grew its tcW 2835 -> 3000, neighbours shrank)
  const autofit = model.autoLayout || (!model.fixedLayout && !model.widthPct)
  // pct-width autofit tables: the min-content floor applies to the resolved
  // widths (Word never wraps below the widest word even when w:tblW is a tiny
  // percentage); growth converts the table to absolute widths for display.
  // pct resolves against the full text column — the render path draws
  // width:N% of the content box and applies the indent as a margin
  let resolvedPct = false
  if (autofit && model.widthPct && model.colWidthsPct?.length && budget > 0) {
    const tableW = (Math.min(fitTwips, availTwips) * model.widthPct) / 100
    if (tableW > 0) {
      widths = model.colWidthsPct.map((p) => Math.round((p / 100) * tableW))
      resolvedPct = true
    }
  }
  if (autofit && (resolvedPct || !model.widthPct) && widths?.length && budget > 0) {
    const mins = minContentColTwips(
      model,
      widths.length,
      metrics,
      !!model.layoutGrid,
      defaults,
    ).map((m) => Math.min(m, budget))
    const declared = widths.reduce((a, b) => a + b, 0)
    const fit = Math.min(fitTwips, availTwips)
    const target = fit - indent
    // Over-wide tblW-auto preferred widths compress to the column less the
    // signed table indent (Word probe 2026-09-17, compat 14 and 15: tblInd -108
    // widens the box by 108, +558 narrows it by 558, the right edge stays on
    // the margin). Compat < 15 measures the indent to the cell text, so the
    // border box hangs by the side cell margins - the left one is already in
    // the legacy indent shift, the right one is added here (centered tables
    // shift nothing and hang on both sides). A nested table sits inside the
    // cell padding, so it never hangs. An explicit dxa tblW is honoured as
    // long as the table stays on the paper (measured: landscape and portrait
    // forms 7-22% wider than the column, negative tblInd, drawn at full width).
    const sideMar = sideMarginTwips(model)
    const leftAligned = model.align !== 'center' && model.align !== 'right'
    const legacyHang = !legacy
      ? 0
      : leftAligned && !model.floatSide
        ? (model.cellMarTwips?.right ?? DEFAULT_CELL_MAR)
        : sideMar
    const box = fit - (leftAligned ? (model.indentTwips ?? 0) : 0) + legacyHang
    const hang = leftAligned ? Math.min(model.indentTwips ?? 0, 0) : 0
    const explicitDxa = !model.autoLayout && !nested && declared + hang <= budget
    const kept =
      resolvedPct || nested
        ? target
        : Math.max(target, explicitDxa ? declared : Math.min(declared, box))
    if (mins.some((m, i) => m > widths![i]) || (!resolvedPct && declared > kept)) {
      const grown = widths.map((w, i) => Math.max(w, mins[i]))
      const overflow = grown.reduce((a, b) => a + b, 0) - kept
      if (overflow > 0) {
        const floors = grown.map((w, i) =>
          nested ? nestedFloorTwips(w, mins[i], sideMar) : reclaimFloorTwips(w, mins[i]),
        )
        const surplus = grown.map((w, i) => Math.max(0, w - floors[i]))
        const totalSurplus = surplus.reduce((a, b) => a + b, 0)
        if (totalSurplus > 0) {
          const take = Math.min(overflow, totalSurplus)
          for (let i = 0; i < grown.length; i++)
            grown[i] -= Math.round((surplus[i] / totalSurplus) * take)
        }
        // min-contents alone can exceed the budget (one huge unbreakable
        // token): compress proportionally like Word instead of handing the
        // excess to clampTableColWidths, which zeroes trailing columns
        const sum = grown.reduce((a, b) => a + b, 0)
        if (sum > kept) {
          const scale = kept / sum
          for (let i = 0; i < grown.length; i++)
            grown[i] = Math.max(1, Math.round(grown[i] * scale))
        }
      }
      widths = grown
      widthsChanged = true
    }
  }
  const { rows, changed: rowsChanged } = mapNestedTables(model, widths, budget, (nt, avail) =>
    expandAutofitColWidths(nt, avail, avail, metrics, true, false, defaults),
  )
  const spill = (m: TableModel) =>
    autofit && widths ? markNoWrapSpill(m, widths, budget, metrics, defaults) : m
  if (!widthsChanged && !rowsChanged) return spill(model)
  const result = withColWidths(model, rows, widthsChanged ? widths : undefined)
  if (widthsChanged && resolvedPct) delete result.widthPct
  return spill(result)
}

/** autofit w:noWrap cells whose line is wider than the page wrap like any cell
 *  (Word, 054_contextual_documentation); a shorter line stays on one line
 *  (media-expenditure-by-campaign); display-only */
function markNoWrapSpill(
  model: TableModel,
  widths: number[],
  budget: number,
  metrics: FontMetricsProvider | null,
  defaults?: RunDefaults,
): TableModel {
  let changed = false
  const rows = model.rows.map((row) => {
    let column = 0
    return row.map((cell) => {
      const start = column
      column += cell.colSpan ?? 1
      if (!cell.noWrap) return cell
      const mar = cell.cellMarTwips ?? model.cellMarTwips
      const pad = (mar?.left ?? DEFAULT_CELL_MAR) + (mar?.right ?? DEFAULT_CELL_MAR)
      const cols = widths.slice(start, column).reduce((a, b) => a + b, 0)
      const room = Math.max(cols, budget) - pad
      if (cellMaxWordPx(cell, metrics, defaults, true) * 15 <= room) return cell
      changed = true
      return { ...cell, noWrapSpill: true }
    })
  })
  return changed ? { ...model, rows } : model
}

/** a floating table hung on the left margin without an offset: Word places
 *  its cell text at the margin like an inline table (compat < 15 probe) */
export function marginHungFloat(model: TableModel): boolean {
  const pos = model.floatPos
  return model.floatSide === 'left' && pos?.horzAnchor === 'margin' && !pos.xSpec && !pos.xTwips
}

/** legacy tblInd (measured to the cell text) as a border-edge indent; display-only */
export function legacyIndentTable(model: TableModel): TableModel {
  if (model.align === 'center' || model.align === 'right') return model
  if (model.floatSide && !marginHungFloat(model)) return model
  // measured to the first cell's text: its own w:tcMar, then the 2s gap and
  // the whole (uncollapsed) border a w:tblCellSpacing table draws before it
  const first = model.rows[0]?.[0]
  const spacing = model.cellSpacingTwips ?? 0
  const shift =
    (first?.cellMarTwips?.left ?? model.cellMarTwips?.left ?? DEFAULT_CELL_MAR) +
    (spacing > 0
      ? 2 * spacing + borderDrawnPx(first?.borders?.left ?? model.borders?.left) * 15
      : 0)
  if (shift <= 0) return model
  // w:tblpPr supersedes w:tblInd, so a float hangs by the cell margin alone
  return { ...model, indentTwips: (model.floatSide ? 0 : (model.indentTwips ?? 0)) - shift }
}

export function displayTable(
  table: TableModel | null,
  rowCapTwips: number | null,
  budget: TableWidthBudget | null,
  options: PmDocOptions = {},
): TableModel | null {
  if (!table) return null
  let t = table
  if (options.legacyTableIndent) t = legacyIndentTable(t)
  if (rowCapTwips != null) t = capTableRowHeights(t, rowCapTwips)
  if (budget != null) {
    t = expandAutofitColWidths(
      t,
      budgetAvail(t, budget),
      budget.fit,
      undefined,
      false,
      options.legacyTableIndent ?? false,
      options.defaultRun,
    )
    t = clampTableColWidths(t, budget.paper)
  }
  return t
}
