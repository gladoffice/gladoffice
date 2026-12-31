// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  blockLocks,
  openedAltOf,
  effectiveCellBorders,
  effectiveCellFill,
  type Block,
  type PropChangeInfo,
  type TableCell,
  type TableModel,
  type TableParagraph,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { borderDrawnPx, collapsedEdgePx } from '../border-metrics'
import type { PmNode, PmDocOptions, RunDefaults } from '../convert'
import { ownOutlineLevel } from '../headings'
import {
  formatAttrs,
  type TableWidthBudget,
  budgetAvail,
  capTableRowHeights,
  clampTableColWidths,
  expandAutofitColWidths,
  marginHungFloat,
  legacyIndentTable,
  displayTable,
} from './to-pm-tables'
import {
  tableStructureSignature,
  tableFormattingSignature,
  tableRowSignatures,
} from './pm-table-model'
import { runsToInline } from './to-pm-inline'

const trackedAttrs = (block: Block | TableParagraph) => {
  const json = (info: object | undefined) => (info ? JSON.stringify(info) : null)
  return {
    pPrChange: 'pPrChange' in block ? block.pPrChange : json((block as Block).pPrChangeInfo),
    paraMarkIns: json(block.paraMarkIns),
    paraMarkDel: json(block.paraMarkDel),
  }
}

/** the content control around a block, with the locks of all of them (control-locks.ts) */
function shellJson(block: Block): string | null {
  const shell = { ...block.sdtShell, ...blockLocks(block) }
  return Object.keys(shell).length ? JSON.stringify(shell) : null
}

export function blockToPmNode(
  block: Block,
  rowCapTwips: number | null = null,
  budget: TableWidthBudget | null = null,
  options: PmDocOptions = {},
): PmNode {
  if (block.altChunk && options.legacyTableIndent)
    options = { ...options, legacyTableIndent: false }
  switch (block.type) {
    case 'heading':
      return {
        type: 'docHeading',
        attrs: {
          docxIndex: block.docxIndex,
          styleId: block.styleId ?? null,
          aiChanged: false,
          level: block.level ?? 1,
          outlineOnly: block.outlineOnly ?? null,
          bookmarks: block.bookmarks ?? null,
          hiddenBookmarks: block.hiddenBookmarks ?? null,
          commentStarts: block.commentStarts ?? null,
          commentEnds: block.commentEnds ?? null,
          // a heading in a content control (a bibliography's title) carries the control's
          // shell like a paragraph, or regenerating it drops the control's opening tags
          sdtShell: shellJson(block),
          ...trackedAttrs(block),
          ...(block.rawPPr?.includes('<w:sectPr') && { sectionBreak: true }),
          ...formatAttrs(block.format, block.runs),
        },
        content: runsToInline(block.runs ?? []),
      }
    case 'listItem':
      return {
        type: 'docListItem',
        attrs: {
          docxIndex: block.docxIndex,
          styleId: block.styleId ?? null,
          aiChanged: false,
          kind: block.list?.kind ?? 'bullet',
          numId: block.list?.numId ?? null,
          ilvl: block.list?.ilvl ?? 0,
          ...ownOutlineLevel(block.rawPPr),
          bookmarks: block.bookmarks ?? null,
          hiddenBookmarks: block.hiddenBookmarks ?? null,
          commentStarts: block.commentStarts ?? null,
          commentEnds: block.commentEnds ?? null,
          sdtShell: shellJson(block),
          ...trackedAttrs(block),
          ...(block.rawPPr?.includes('<w:sectPr') && { sectionBreak: true }),
          ...formatAttrs(block.format, block.runs),
        },
        content: runsToInline(block.runs ?? []),
      }
    case 'paragraph':
      return {
        type: 'docParagraph',
        attrs: {
          docxIndex: block.docxIndex,
          styleId: block.styleId ?? null,
          aiChanged: false,
          bookmarks: block.bookmarks ?? null,
          hiddenBookmarks: block.hiddenBookmarks ?? null,
          commentStarts: block.commentStarts ?? null,
          commentEnds: block.commentEnds ?? null,
          sdtShell: shellJson(block),
          ...trackedAttrs(block),
          ...(block.rawPPr?.includes('<w:sectPr') && { sectionBreak: true }),
          ...formatAttrs(block.format, block.runs),
        },
        content: runsToInline(block.runs ?? []),
      }
    case 'table': {
      const table = block.table ?? { rows: [[{ paras: [''] }]] }
      const node = tableModelToPmNode(
        table,
        block.docxIndex,
        block.blockRevision ?? null,
        rowCapTwips,
        budget ? budgetAvail(table, budget) : null,
        budget?.fit ?? null,
        budget?.paper ?? null,
        options.legacyTableIndent ?? false,
        options.defaultRun,
      )
      // content-control member tables need the shell for chrome hit-testing
      const sdtShell = shellJson(block)
      if (sdtShell) node.attrs = { ...node.attrs, sdtShell }
      return node
    }
    default:
      // image / passthrough: protected whole-unit blocks
      return {
        type: 'docProtected',
        attrs: {
          docxIndex: block.docxIndex,
          ...(blockLocks(block).locks && { sdtShell: shellJson(block) }),
          blockRevision: block.blockRevision ?? null,
          blockType: block.type,
          styleId: block.styleId ?? null,
          label: block.label ?? block.type,
          previewText: block.previewText ?? '',
          alt: openedAltOf(block.originalXml ?? '', block.imageRId),
          leftOut: block.leftOut ?? null,
          imageHref: block.imageHref ?? null,
          imageDataUrl: block.imageDataUrl ?? null,
          imageSvg: block.imageVectorUrl ?? null,
          oleProgId: block.oleProgId ?? null,
          imageWidthPx: block.imageWidthPx ?? null,
          imageHeightPx: block.imageHeightPx ?? null,
          imageCrop: block.imageCrop ?? null,
          imageEffects: block.imageEffects ?? null,
          imageFillRect: block.imageFillRect ?? null,
          imageLeadingText: block.imageLeadingText ?? null,
          imageLeadingFont: block.imageLeadingFont ?? null,
          imageLeadingExplicitSpaceWidthPx: block.imageLeadingExplicitSpaceWidthPx ?? null,
          imageLeadingImplicitSpaceCount: block.imageLeadingImplicitSpaceCount ?? null,
          imageParagraphIndentLeft: block.imageParagraphIndentLeft ?? null,
          imageParagraphIndentRight: block.imageParagraphIndentRight ?? null,
          imageParagraphIndentFirstLine: block.imageParagraphIndentFirstLine ?? null,
          imageParagraphSpaceBefore: block.imageParagraphSpaceBefore ?? null,
          imageParagraphSpaceAfter: block.imageParagraphSpaceAfter ?? null,
          imageEffectExtentTopPx: block.imageEffectExtentTopPx ?? null,
          imageEffectExtentBottomPx: block.imageEffectExtentBottomPx ?? null,
          imageAlign: block.imageAlign ?? null,
          imageWrap: block.imageWrap ?? null,
          imageBand: block.imageBand ?? false,
          imageWrapDistTopEmu: block.imageWrapDistTopEmu ?? null,
          imageWrapDistBottomEmu: block.imageWrapDistBottomEmu ?? null,
          imageWrapDistLeftEmu: block.imageWrapDistLeftEmu ?? null,
          imageWrapDistRightEmu: block.imageWrapDistRightEmu ?? null,
          imageZOrder: block.imageZOrder ?? null,
          imageOffsetXEmu: block.imageOffsetXEmu ?? null,
          imageOffsetYEmu: block.imageOffsetYEmu ?? null,
          imageRelV: block.imageRelV ?? null,
          imageRelH: block.imageRelH ?? null,
          imageAnchorLocked: block.imageAnchorLocked ?? false,
          imagePosH: block.imagePosH ?? null,
          imagePosV: block.imagePosV ?? null,
          imageRotDeg: block.imageRotDeg ?? null,
          imageFlipH: block.imageFlipH ?? false,
          imageFlipV: block.imageFlipV ?? false,
          imageBorder: block.imageBorder ?? null,
          table: displayTable(block.table ?? null, rowCapTwips, budget, options),
          fieldDisplay: block.fieldDisplay ?? null,
          diagramDisplay: block.diagramDisplay ?? null,
          decorative: block.decorative ?? false,
          ruleColorHex: block.ruleColorHex ?? null,
          ruleThicknessPx: block.ruleThicknessPx ?? null,
          ruleWidthPx: block.ruleWidthPx ?? null,
          brokenImage: block.brokenImage ?? false,
          invisibleMarker: block.invisibleMarker ?? false,
          anchorLine: block.anchorLine
            ? {
                styleId: block.anchorLine.styleId ?? null,
                ...formatAttrs(block.anchorLine.format),
                ...(block.anchorLine.clear ? { clear: block.anchorLine.clear } : {}),
              }
            : null,
          textboxes: block.textboxes ?? null,
          anchorSnapToGrid: block.anchorSnapToGrid ?? null,
          strayRuns: block.strayRuns ?? null,
          strayStyleId: block.strayStyleId ?? null,
          strayIndent: block.strayIndent ?? null,
          strayAlign: block.strayAlign ?? null,
          strayList: block.strayList ?? null,
          formulaDisplay: block.formulaDisplay ?? null,
          chartDisplay: block.chartDisplay ?? null,
        },
      }
  }
}

function cellRowSpan(model: TableModel, row: number, cell: number, positions: number[][]): number {
  const current = model.rows[row][cell]
  if (current.vMerge !== 'restart') return 1
  const gridColumn = positions[row][cell]
  let span = 1
  for (let r = row + 1; r < model.rows.length; r++) {
    const index = positions[r].indexOf(gridColumn)
    if (index === -1 || model.rows[r][index].vMerge !== 'continue') break
    span++
  }
  return span
}

const cellBorderPx = borderDrawnPx

/** collapsed left/right line widths (drawn px) a cell's text inset must absorb, the
 *  neighbours' lines included; null when both sides fall back to the table-level default */
export function collapsedCellBw(
  row: TableModel['rows'][number],
  index: number,
): { l?: number; r?: number } | null {
  const cell = row[index]
  const own = effectiveCellBorders(cell)
  const l = collapsedEdgePx(own?.left, effectiveCellBorders(row[index - 1] ?? {})?.right)
  const r = collapsedEdgePx(own?.right, effectiveCellBorders(row[index + 1] ?? {})?.left)
  if (l === undefined && r === undefined) return null
  return { ...(l !== undefined ? { l } : {}), ...(r !== undefined ? { r } : {}) }
}

/** Inner clip-box height (twips) for cells of hRule="exact" rows — Word clips overflow
 *  instead of growing the row. A merged cell clips at its rows' summed height when every
 *  row it spans is exact (docs-word-fidelity.md, 9). null = some row is not exact. */
export function cellClipTwips(
  model: Pick<TableModel, 'rowHeightsTwips' | 'rowHeightRules' | 'cellMarTwips' | 'borders'> & {
    rows: { length: number }
  },
  rowIndex: number,
  cell: Pick<TableCell, 'cellMarTwips' | 'borders' | 'styleBorders'>,
  rowSpan: number,
): number | null {
  const last = rowIndex + Math.max(1, rowSpan) - 1
  let h = 0
  for (let r = rowIndex; r <= last; r++) {
    const rowH = model.rowHeightsTwips?.[r]
    if (model.rowHeightRules?.[r] !== 'exact' || !rowH) return null
    h += rowH
  }
  const padTop = cell.cellMarTwips?.top ?? model.cellMarTwips?.top ?? 0
  const padBottom = cell.cellMarTwips?.bottom ?? model.cellMarTwips?.bottom ?? 0
  // collapsed borders straddle the row edges: half of each eats into the row height
  const lines = effectiveCellBorders(cell)
  const bTop = lines?.top ?? (rowIndex === 0 ? model.borders?.top : model.borders?.insideH)
  const bBottom =
    lines?.bottom ??
    (last === model.rows.length - 1 ? model.borders?.bottom : model.borders?.insideH)
  const borderTwips = Math.round(((cellBorderPx(bTop) + cellBorderPx(bBottom)) / 2) * 15)
  return Math.max(0, h - padTop - padBottom - borderTwips)
}

/** attributes that are not a property's: the raw bytes are settled by themselves, columns stay */
const NOT_OLD =
  /^(?:raw|original|rowspan|colwidth|colWidths|widthPx|clipHeightTwips|prChange)|Revision$/

const trackedProps = (info: PropChangeInfo | null | undefined) =>
  info ? { author: info.author, date: info.date, old: null } : null

/** The cells a split made of the cell at `i`: as many as its old span says, those beside it inserted.
 *  The span is the file's, as the old view's grid also counts the inserted cells and is narrowed. */
function splitCells(row: PmNode[], i: number): PmNode[] | null {
  const [now, old] = String(row[i]!.attrs!.rawTcPr).split('<w:tcPrChange')
  const spanIn = (tcPr = '') => Number(/<w:gridSpan\b[^>]*?\bw:val="(\d+)"/.exec(tcPr)?.[1] ?? 1)
  const span = spanIn(old)
  const cells = row.slice(i, i + span)
  const isSplit =
    span > 1 &&
    spanIn(now) === 1 &&
    cells.length === span &&
    cells.every(({ attrs }) => attrs!.colspan === 1 && attrs!.rowspan === 1) &&
    cells
      .slice(1)
      .every(({ attrs }) => (attrs!.cellRevision as TableCell['cellRevision'])?.kind === 'ins')
  return isSplit ? cells : null
}

// A split can be undone when the old span takes back the cells inserted beside it.
function sameGrid(row: PmNode[], old: PmNode[]): boolean {
  // The old span and its insertions widen the old grid, padding the other rows.
  const padded = old.length === row.length + 1 && old.at(-1)!.attrs!.gridGap
  if (row.length !== old.length && !padded) return false
  return row.every(({ attrs }, i) => {
    const was = old[i]!.attrs!
    const { gridGap, colspan, rowspan } = attrs!
    if (gridGap !== was.gridGap || rowspan !== was.rowspan) return false
    // a cell without a change of its own differs only by the narrowed grid
    return colspan === was.colspan || !attrs!.prChange || !!splitCells(row, i)
  })
}

/** Gives each tracked property change of a table, its rows and cells the attributes it had before.
 *  A row whose grid cannot be restored keeps none: Reject leaves its changes pending. */
function keepOldProps(table: PmNode, before: PmNode): void {
  const change = (node: PmNode) =>
    node.attrs!.prChange as { old: Record<string, unknown>; cells?: Record<string, object> } | null
  const style = change(table)
  const keep = (node: PmNode, was: PmNode, split?: PmNode[] | null) => {
    const attrs = node.attrs!
    const own = change(node)
    if (!own && !style) return
    if (own) own.old = {}
    for (const [key, value] of Object.entries(was.attrs!)) {
      if (NOT_OLD.test(key) || JSON.stringify(value) === JSON.stringify(attrs[key])) continue
      if (style && /^(styleFill|styleBorders|styleAlign|bold|color|collapsedBw)$/.test(key)) {
        const cells = (style.cells ??= {})
        Object.assign((cells[attrs.cellPlace as string] ??= {}), { [key]: value })
      } else if (own) own.old[key] = value
    }
    if (own && split) {
      const colwidth = attrs.colwidth && split.flatMap((cell) => cell.attrs!.colwidth)
      Object.assign(own.old, { colspan: split.length, colwidth })
    }
  }
  keep(table, before)
  table.content!.forEach((row, r) => {
    const old = before.content![r]!
    if (!sameGrid(row.content!, old.content!)) return
    keep(row, old)
    row.content!.forEach((cell, c) => keep(cell, old.content![c]!, splitCells(row.content!, c)))
  })
}

/** free side beside a text-anchored float below which Word's side text is only word fragments */
const FLOAT_SIDE_MIN_TWIPS = 1440

export function tableModelToPmNode(...[model, ...rest]: Parameters<typeof tableNode>): PmNode {
  const table = tableNode(model, ...rest)
  if (model.before) keepOldProps(table, tableNode(model.before, ...rest))
  return table
}

function tableNode(
  model: TableModel,
  docxIndex: number | null = null,
  blockRevision: Block['blockRevision'] | null = null,
  rowCapTwips: number | null = null,
  availTwips: number | null = null,
  fitTwips: number | null = null,
  paperTwips: number | null = null,
  legacyIndent = false,
  defaults?: RunDefaults,
): PmNode {
  if (legacyIndent) model = legacyIndentTable(model)
  if (rowCapTwips != null) model = capTableRowHeights(model, rowCapTwips)
  if (availTwips != null) {
    model = expandAutofitColWidths(
      model,
      availTwips,
      fitTwips ?? availTwips,
      undefined,
      false,
      legacyIndent,
      defaults,
    )
    model = clampTableColWidths(model, paperTwips ?? availTwips)
  }
  // counted with those in vertically merged cells, which no node holds
  const nested = model.rows.flat().flatMap((cell) => cell.nestedTables ?? [])
  const nestedPlace = (table: TableModel) =>
    docxIndex === null ? null : `${docxIndex}.${nested.indexOf(table)}`
  const positions = model.rows.map((row) => {
    let column = 0
    return row.map((cell) => {
      const at = column
      column += cell.colSpan ?? 1
      return at
    })
  })
  // rows where a merged cell from a row above ends, holding a cell of their own (tables.ts vMergeEnd)
  const mergeEnds = new Set<number>()
  model.rows.forEach((row, r) =>
    row.forEach((_, c) => {
      const span = cellRowSpan(model, r, c, positions)
      const end = r + span - 1
      if (span > 1 && model.rows[end].some((cell) => cell.vMerge !== 'continue')) mergeEnds.add(end)
    }),
  )
  // 1 px = 15 twips (96dpi); use real values when absolute grid widths exist, fall back to percentage approximation otherwise.
  // No px floor on real grids: form grids hold dozens of sliver columns that only sit inside spanned cells
  const widthPx = model.colWidthsTwips
    ? model.colWidthsTwips.map((width) => Math.max(1, Math.round(width / 15)))
    : model.colWidthsPct?.map((width) => Math.max(24, Math.round(width * 6.24)))
  const hasHeaderRow =
    model.rows.length > 1 &&
    model.rows[0].every((cell) => cell.bold || effectiveCellFill(cell) !== undefined)
  // w:tblpPr tables taller than any single page cannot float: Word flows/splits
  // them across pages, while the zero-flow-height float model collapses the
  // whole document to one page (137-row glossary, LO batch2 sample 0219).
  // Minimum height = one 12pt line per row; 12960 twips ≈ the shortest common
  // usable page (Letter, 1in margins).
  const minHeightTwips = model.rows.reduce(
    (sum, _row, i) => sum + Math.max(model.rowHeightsTwips?.[i] ?? 0, 240),
    0,
  )
  const tblFloatSource = model.floatSide ?? null
  // Word splits text-anchored floating tables across page boundaries instead of
  // pushing them whole; a float that leaves less than ~1in beside it hosts a
  // few word fragments at most (Word probe 2026-09-04), so flowing it inline
  // reproduces the split and stops the push from opening a near-blank page
  // (prod100r4/68). It also keeps the next block's line boxes, which CSS drops
  // below a float they cannot sit beside, from turning that block into one
  // float-spanning over-page line that clips away a page of content (SAS
  // batch 2 sample 028). Only the subset that STARTS at the column's left edge
  // (within ~1in of the paper edge for page anchors, at the margin otherwise):
  // inline flow reproduces its geometry, while a mid-page X keeps the
  // clamped-float rendering (#1111 cap-table corpus).
  const floatX = model.floatPos?.xTwips ?? 0
  const floatSpan =
    (model.floatPos?.horzAnchor === 'page' ? 0 : floatX) +
    (model.colWidthsTwips?.reduce((a, b) => a + b, 0) ?? 0) +
    (model.floatPos?.distanceTwips?.right ?? 0)
  const floatNoSideRoom =
    (model.floatPos?.vertAnchor ?? 'text') === 'text' &&
    (model.floatPos?.horzAnchor === 'page' ? floatX <= 1440 : floatX <= 720) &&
    fitTwips != null &&
    floatSpan > fitTwips - FLOAT_SIDE_MIN_TWIPS
  const tblFloatSuppressed = tblFloatSource !== null && (minHeightTwips > 12960 || floatNoSideRoom)
  const tblFloat = tblFloatSuppressed ? null : tblFloatSource
  const table: PmNode = {
    type: 'docTable',
    attrs: {
      docxIndex,
      blockRevision,
      prChange: trackedProps(model.tblPrChange),
      colWidthsPct: model.colWidthsPct ?? null,
      colWidthsTwips: model.colWidthsTwips ?? null,
      // never narrower than the grid: Word's autofit columns hold their widest
      // line with zero slack, so rounding the table down wraps that line
      widthPx:
        !model.widthPct && model.colWidthsTwips && widthPx
          ? Math.max(
              widthPx.length,
              Math.ceil(model.colWidthsTwips.reduce((sum, width) => sum + width, 0) / 15 - 1e-6),
            )
          : null,
      widthPct: model.widthPct ?? null,
      cellMar: model.cellMarTwips ?? null,
      cellSpacingTwips: model.cellSpacingTwips ?? null,
      tblFill: model.fill ?? null,
      cellMarEdited: false,
      borders: model.borders ?? null,
      tblAlign: model.align ?? null,
      tblFloat,
      tblFloatSource,
      tblFloatSuppressed,
      tblFloatXTwips: model.floatPos?.xTwips ?? null,
      tblFloatYTwips: model.floatPos?.yTwips ?? null,
      tblFloatHorzAnchor: model.floatPos?.horzAnchor ?? null,
      tblFloatVertAnchor: model.floatPos?.vertAnchor ?? null,
      tblFloatXSpec: model.floatPos?.xSpec ?? null,
      tblFloatYSpec: model.floatPos?.ySpec ?? null,
      tblFloatDistance: model.floatPos?.distanceTwips ?? null,
      tblFloatWidthPx:
        tblFloatSource && widthPx ? widthPx.reduce((sum, width) => sum + width, 0) : null,
      tblFloatEdited: false,
      tblAutoFit: model.autoFit ?? (model.autoLayout ? 'contents' : 'fixed'),
      tblAutoFitEdited: false,
      tblFixedLayout: model.fixedLayout ?? false,
      tblDrawFixed: model.drawFixed ?? false,
      noOwnBorders: model.bordersFromStyle ?? (docxIndex !== null && !model.borders),
      // w:tblpPr supersedes w:tblInd: a float keeps only the legacy cell-margin hang
      indentTwips:
        tblFloat && !(legacyIndent && marginHungFloat(model)) ? null : (model.indentTwips ?? null),
      tblStyleId: model.tblStyleId ?? null,
      tblLook: model.tableLook ?? null,
      tblLookEdited: false,
      bidiVisual: model.bidiVisual ?? false,
      tblCaption: model.caption ?? null,
      tblDescription: model.description ?? null,
      tblAltEdited: false,
      originalStructure: null,
      originalFormatting: null,
      originalRows: null,
    },
    content: model.rows.map((row, rowIndex) => ({
      type: 'docTableRow',
      attrs: {
        heightTwips: model.rowHeightsTwips?.[rowIndex] ?? null,
        heightRule: model.rowHeightRules?.[rowIndex] ?? null,
        repeatHeader: model.repeatHeaderRows?.[rowIndex] ?? false,
        repeatHeaderEdited: false,
        cantSplit: model.rowCantSplit?.[rowIndex] ?? false,
        cantSplitEdited: false,
        rawTrPr: model.rawTrPrs?.[rowIndex] ?? null,
        rowRevision: model.rowRevisions?.[rowIndex] ?? null,
        prChange: trackedProps(model.rowPrChanges?.[rowIndex]),
        vMergeEnd: mergeEnds.has(rowIndex),
        rowSource: rowIndex,
      },
      content: row.flatMap((cell, cellIndex) => {
        if (cell.vMerge === 'continue') return []
        const start = positions[rowIndex][cellIndex]
        const colspan = cell.colSpan ?? 1
        const rowspan = cellRowSpan(model, rowIndex, cellIndex, positions)
        return [
          {
            type: hasHeaderRow && rowIndex === 0 ? 'docTableHeader' : 'docTableCell',
            attrs: {
              colspan,
              rowspan,
              clipHeightTwips: cellClipTwips(model, rowIndex, cell, rowspan),
              colwidth: widthPx ? widthPx.slice(start, start + colspan) : null,
              gridGap: cell.gridGap ?? false,
              cellMar: cell.cellMarTwips ?? null,
              textDirection: cell.textDirection ?? null,
              noWrap: cell.noWrap ?? null,
              noWrapSpill: cell.noWrapSpill ?? false,
              tcPrEdited: false,
              fill: cell.fill ?? null,
              styleFill: cell.styleFill ?? null,
              color: cell.styleColor ?? null,
              bold: cell.styleBold ?? false,
              align: cell.align ?? null,
              styleAlign: cell.styleAlign ?? null,
              vAlign: cell.vAlign ?? null,
              borders: cell.borders ?? null,
              styleBorders: cell.styleBorders ?? null,
              collapsedBw: collapsedCellBw(row, cellIndex),
              rawTcPr: cell.rawTcPr ?? null,
              cellPlace: docxIndex === null ? null : `${docxIndex}.${rowIndex}.${cellIndex}`,
              cellRevision: cell.cellRevision ?? null,
              prChange: trackedProps(cell.tcPrChange),
            },
            content: cellContentNodes(cell, nestedPlace),
          },
        ]
      }),
    })),
  }
  table.attrs!.originalStructure = tableStructureSignature(table)
  table.attrs!.originalFormatting = tableFormattingSignature(table)
  table.attrs!.originalRows = tableRowSignatures(table)
  return table
}

/** cell paragraphs with nested tables (read-only atoms) spliced in at their anchors */
function cellContentNodes(cell: TableCell, place: (table: TableModel) => string | null): PmNode[] {
  const paraNodes: PmNode[] = (
    cell.richParas?.length
      ? cell.richParas
      : (cell.paras.length > 0 ? cell.paras : ['']).map((text) => ({
          align: cell.align,
          runs: text === '' ? [] : [{ text, bold: cell.bold, color: cell.color }],
        }))
  ).map((paragraph, pi, all) => {
    const list = 'list' in paragraph ? paragraph.list : undefined
    const styleId = ('styleId' in paragraph ? paragraph.styleId : undefined) ?? null
    const markHidden = !!cell.hideMark && pi === all.length - 1
    const tracked = trackedAttrs(paragraph as TableParagraph)
    const cellSdt =
      'control' in paragraph && paragraph.control ? JSON.stringify(paragraph.control) : null
    const { commentStarts, commentEnds, bookmarks, hiddenBookmarks } = paragraph as TableParagraph
    const ranges = { commentStarts, commentEnds, bookmarks, hiddenBookmarks }
    return list
      ? {
          type: 'docListItem',
          attrs: {
            ...formatAttrs(paragraph, paragraph.runs),
            ...ranges,
            markHidden,
            cellSource: pi,
            cellSdt,
            ...tracked,
            styleId,
            kind: list.kind,
            numId: list.numId,
            ilvl: list.ilvl,
          },
          content: runsToInline(paragraph.runs),
        }
      : {
          type: 'docParagraph',
          attrs: {
            ...formatAttrs(paragraph, paragraph.runs),
            ...ranges,
            markHidden,
            styleId,
            cellSource: pi,
            cellSdt,
            ...tracked,
          },
          content: runsToInline(paragraph.runs),
        }
  })
  // fidelity on save comes from the outer table's bytes; reverse insertion keeps anchors valid
  const inserts: Array<{ at: number; node: PmNode }> = []
  const nested = cell.nestedTables ?? []
  for (let i = 0; i < nested.length; i++) {
    inserts.push({
      at: Math.min(cell.nestedTableAnchors?.[i] ?? paraNodes.length, paraNodes.length),
      node: { type: 'docNestedTable', attrs: { model: nested[i], place: place(nested[i]) } },
    })
  }
  // anchored shapes/textboxes (display-only): a zero-width float strut before
  // each group's anchor paragraph, so the boxes' positionV offsets resolve from
  // that paragraph like Word and the row grows to max(text, boxes)
  const boxes = cell.anchoredBoxes ?? []
  const boxGroups = new Map<number, TextboxDisplay[]>()
  for (let i = 0; i < boxes.length; i++) {
    const at = Math.min(cell.anchoredBoxAnchors?.[i] ?? 0, paraNodes.length)
    const group = boxGroups.get(at)
    if (group) group.push(boxes[i])
    else boxGroups.set(at, [boxes[i]])
  }
  for (const [at, group] of boxGroups) {
    inserts.push({ at, node: { type: 'docCellBoxes', attrs: { boxes: group, cellSource: at } } })
  }
  const content = [...paraNodes]
  inserts.sort((a, b) => a.at - b.at)
  for (let i = inserts.length - 1; i >= 0; i--) {
    content.splice(inserts[i].at, 0, inserts[i].node)
  }
  return content
}
