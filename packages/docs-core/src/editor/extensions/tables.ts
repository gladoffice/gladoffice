// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension, Node } from '@tiptap/core'
import { DOMSerializer, type DOMOutputSpec, type Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  CellSelection,
  addRowAfter,
  columnResizing,
  columnResizingPluginKey,
  deleteTable,
  goToNextCell,
  isInTable,
  tableEditing,
} from '@tiptap/pm/tables'
import { textAlignDecl } from '../text-effects'
import { htmlSpanAttr } from '../html-inert'
import { hexColor } from '../text-color'
import type { TableCell, TableModel, TextboxDisplay } from '@gladoffice/docx-engine'
import {
  type BorderLine,
  borderDrawnPx,
  borderTruePx,
  cellDiagonalCss,
  cellPadPx,
} from '../border-metrics'
import { borderLineCss } from '../hf-dom'
import { DK_SIDE, dkBackground, dkBorder, dkColor, dkTableBorders } from '../dark-page'
import { fillInk } from '../shading-ink'
import { TRACK_IGNORE } from '../revisions'
import { cellSpacingGridSharesTwips } from '../convert'
import { constrainTableWidthAtCell } from '../table-sizing'
import { tableColumnDrag } from '../table-column-drag'
import { cellBoxesSpec, renderTableSpec } from '../protected-render'
import { pasteIntoField, tdParas } from './protected-editing'

const tableCellAttrs = {
  vAlign: { default: null as string | null },
  borders: { default: null as Record<string, unknown> | null },
  rawTcPr: { default: null as string | null },
  /** tcPr w:cellIns/w:cellDel cell revision ({kind, author, ...} | null) */
  cellRevision: { default: null as Record<string, string> | null },
  cellMar: { default: null as Record<string, number> | null },
  /** display-only: drawn px of the collapsed left/right lines incl. a neighbour's (convert.ts) */
  collapsedBw: { default: null as Record<string, number> | null },
  textDirection: { default: null as string | null },
  /** w:noWrap (tri-state: null = as parsed) */
  noWrap: { default: null as boolean | null },
  /** textDirection / cellMar / noWrap were edited: save writes them from the attrs */
  tcPrEdited: { default: false },
  /** inner clip-box height (twips) when the row is hRule="exact" (computed in convert.ts) */
  clipHeightTwips: { default: null as number | null },
  /** display placeholder for the row's w:gridBefore/w:gridAfter columns (borderless, not saved as w:tc) */
  gridGap: { default: false },
  colspan: { default: 1, parseHTML: htmlSpanAttr('colspan') },
  rowspan: { default: 1, parseHTML: htmlSpanAttr('rowspan') },
  colwidth: { default: null as number[] | null },
  fill: { default: null as string | null },
  color: { default: null as string | null },
  bold: { default: false },
  align: { default: null as string | null },
}

export function borderWidthPx(b: BorderLine): number {
  return borderDrawnPx(b)
}

/** true drawn thickness (border-metrics.ts) minus the whole px we draw. Word lays rows out
 *  with the true width (probe 2026-09-04: 0.5pt adds 0.667px per row, 1pt 1.333px);
 *  the td::before spacer in styles.css gives this back to the row height */
export function borderSnapDeltaPx(b: BorderLine): number {
  return borderTruePx(b) - borderDrawnPx(b)
}

export const bdDeltaCss = (side: 'top' | 'bottom', b: BorderLine): string =>
  `--cell-bd-${side === 'top' ? 't' : 'b'}:${borderSnapDeltaPx(b).toFixed(3)}px`

/** Word advances a declared-height row by trHeight PLUS the true gridline width
 *  (CSS collapsed borders fit inside the tr height): the table emits --doc-row-eat
 *  from insideH, rows with explicit tcBorders resolve their own gridline (sas 035/048) */
export function tableRowEatCss(borders: TableBordersAttr | null, cellSpacing: boolean): string[] {
  // spaced cells never collapse a gridline into the row height
  if (cellSpacing) return ['--doc-row-grid:0']
  const insideH = borders?.insideH
  if (!insideH || insideH.style === 'none' || insideH.style === 'nil') return []
  return [`--doc-row-eat:${borderTruePx(insideH).toFixed(2)}px`]
}

export type CellMarTwips = { top?: number; bottom?: number } | null | undefined

/** An atLeast w:trHeight floors the cell CONTENT; the vertical cell margins sit on
 *  top of it (Word probe 2026-09-23, Calibri 11 single-line row, trHeight 440 with
 *  tcMar 0/100/200 twips -> 23.04/33.12/42.96pt). CSS `height` on a tr includes the
 *  cell padding, so the declared height has to carry the margins itself. Cells with
 *  no w:tcMar fall back to the table's --doc-cell-pad-*. hRule=exact keeps the bare
 *  value (probe C08: 27.12pt, neither model). */
function rowPadExpr(cellMars: CellMarTwips[]): string {
  const terms = new Set<string>()
  for (const m of cellMars) {
    if (m?.top !== undefined && m.bottom !== undefined)
      terms.add(`${((m.top + m.bottom) / 15).toFixed(2)}px`)
    else
      terms.add(
        `${m?.top !== undefined ? `${(m.top / 15).toFixed(2)}px` : 'var(--doc-cell-pad-t,0px)'} + ` +
          `${m?.bottom !== undefined ? `${(m.bottom / 15).toFixed(2)}px` : 'var(--doc-cell-pad-b,0px)'}`,
      )
  }
  if (terms.size === 0) return 'var(--doc-cell-pad-t,0px) + var(--doc-cell-pad-b,0px)'
  if (terms.size === 1) return [...terms][0]
  return `max(${[...terms].join(', ')})`
}

/** cells: gridBefore/gridAfter placeholders must be filtered out by the caller */
export function rowHeightCss(
  heightTwips: number,
  cellBorders: Array<{ top?: BorderLine; bottom?: BorderLine } | null | undefined>,
  cellMars: CellMarTwips[] = [],
  heightRule: 'atLeast' | 'exact' | null = null,
): string {
  let explicit = 0
  let inherits = false
  for (const b of cellBorders) {
    if (!b?.top || !b?.bottom) inherits = true
    explicit = Math.max(explicit, borderTruePx(b?.top), borderTruePx(b?.bottom))
  }
  const fixed =
    heightRule === 'exact'
      ? `${((heightTwips / 1440) * 96).toFixed(1)}px`
      : `${((heightTwips / 1440) * 96).toFixed(1)}px + ${rowPadExpr(cellMars)}`
  if (explicit > 0) {
    const line = inherits
      ? `max(${explicit.toFixed(2)}px, var(--doc-row-eat,0px))`
      : `${explicit.toFixed(2)}px`
    return `height:calc(${fixed} + ${line} * var(--doc-row-grid,1))`
  }
  if (inherits) return `height:calc(${fixed} + var(--doc-row-eat,0px))`
  return heightRule === 'exact' ? `height:${fixed}` : `height:calc(${fixed})`
}

function tableCellHtml(node: PmNode): Record<string, string> {
  const attrs: Record<string, string> = {}
  // gap placeholders never save back as w:tc, so typed text would vanish — keep
  // them inert (data-grid-gap: not in-flow evidence for the .cell-vert switch)
  if (node.attrs.gridGap) {
    attrs.contenteditable = 'false'
    attrs['data-grid-gap'] = '1'
  }
  if (node.attrs.colspan > 1) attrs.colspan = String(node.attrs.colspan)
  if (node.attrs.rowspan > 1) attrs.rowspan = String(node.attrs.rowspan)
  if (node.attrs.colwidth) attrs['data-colwidth'] = (node.attrs.colwidth as number[]).join(',')
  const cellBorders = node.attrs.borders as Record<
    string,
    { style: string; szEighths?: number; color?: string }
  > | null
  // collapsed line width per vertical side (convert.ts, neighbour-aware): a nil own
  // side still has the neighbour's line inside its box, and the text inset must absorb it
  const collapsedBw = node.attrs.collapsedBw as { l?: number; r?: number } | null
  const collapsedOf = (side: 'left' | 'right') => collapsedBw?.[side === 'left' ? 'l' : 'r']
  const bwCss = (side: 'left' | 'right'): string => {
    const w = collapsedOf(side) ?? borderWidthPx(cellBorders?.[side])
    return `--cell-bw-${DK_SIDE[side]}:${w}px`
  }
  const borderCss = (side: 'top' | 'right' | 'bottom' | 'left'): string => {
    const v = borderLineCss(cellBorders?.[side])
    if (!v) {
      return (side === 'left' || side === 'right') && collapsedOf(side) !== undefined
        ? bwCss(side)
        : ''
    }
    const css = `border-${side}:${v};${dkBorder(DK_SIDE[side], v)}`
    // the text inset rule (styles.css) needs the overriding side's width
    return side === 'left' || side === 'right'
      ? `${css};${bwCss(side)}`
      : `${css};${bdDeltaCss(side, cellBorders?.[side])}`
  }
  const mar = node.attrs.cellMar as Record<string, number> | null
  const cellColor = hexColor(node.attrs.color)
  const cellFill = hexColor(node.attrs.fill)
  // w:tl2br / w:tr2bl cross the whole cell, so they paint as background layers
  // over the fill rather than through the border box
  const diagonalLayers = (['tl2br', 'tr2bl'] as const)
    .map((side) => cellDiagonalCss(cellBorders?.[side], side))
    .filter((v): v is string => v !== null)
  const styles = [
    // gridBefore/gridAfter placeholder: bare grid space (inline border beats the --doc-b-* cell rules)
    node.attrs.gridGap ? 'border:none;background:none' : '',
    // vertical-text cells: content lives in an absolute .cell-vert wrapper (see
    // tableCellSpec) anchored to this cell
    node.attrs.textDirection ? 'position:relative' : '',
    // font-weight before background: jsdom's CSSOM drops the background getter
    // when font-weight follows it (order is irrelevant to real browsers)
    node.attrs.bold ? 'font-weight:600' : '',
    // authored colors stay the declaration; the --dk-* twins feed the dark page
    // (dark-page.ts). background-color, not the shorthand: jsdom's CSSOM drops a
    // `background` shorthand that shares the attribute with a custom property
    cellColor ? `color:#${cellColor};${dkColor(cellColor)}` : '',
    cellFill ? `background-color:#${cellFill};${dkBackground(`#${cellFill}`)}` : '',
    node.attrs.align ? textAlignDecl(String(node.attrs.align)) : '',
    node.attrs.noWrap ? 'white-space:nowrap' : '',
    node.attrs.vAlign && node.attrs.vAlign !== 'top'
      ? `vertical-align:${node.attrs.vAlign === 'center' ? 'middle' : 'bottom'}`
      : '',
    borderCss('top'),
    borderCss('left'),
    borderCss('bottom'),
    borderCss('right'),
    diagonalLayers.length ? `background-image:${diagonalLayers.join(',')}` : '',
    // tcMar only overrides declared sides; the rest inherit the table-level --doc-cell-pad-*
    ...(['top', 'left', 'bottom', 'right'] as const).map((side) =>
      mar?.[side] !== undefined ? `--doc-cell-pad-${DK_SIDE[side]}:${cellPadPx(mar[side])}` : '',
    ),
    Array.isArray(node.attrs.colwidth)
      ? `width:${(node.attrs.colwidth as number[]).reduce((sum, width) => sum + width, 0)}px`
      : '',
  ].filter(Boolean)
  if (styles.length > 0) attrs.style = styles.join(';')
  {
    const ink = fillInk(cellFill)
    if (ink) attrs['data-ink'] = ink
  }
  const cellRev = node.attrs.cellRevision as { kind?: string; author?: string } | null
  if (cellRev?.kind) {
    attrs.class = `cell-rev-${cellRev.kind}`
    if (cellRev.author) attrs.title = cellRev.author
  }
  return attrs
}

/** exact-height rows clip via a fixed-height inner box: td height is min-height
 *  semantics in CSS table layout, so the td itself can never produce overflow */
export function cellClipStyle(vAlign: string | null, clipTwips: number): string {
  return [
    `height:${(clipTwips / 15).toFixed(1)}px`,
    // replicate the td's vertical-align inside the fixed box (the box fills the cell);
    // 'safe' falls back to start when content overflows — Word keeps the top and clips
    // the bottom edge regardless of vAlign
    ...(vAlign === 'center'
      ? ['display:grid', 'align-content:safe center']
      : vAlign === 'bottom'
        ? ['display:grid', 'align-content:safe end']
        : []),
  ].join(';')
}

/** tbRl = vertical right-to-left (vertical-rl), btLr = rotated 90° counterclockwise (sideways-lr) */
export function cellWritingMode(textDirection: string | null): string | null {
  if (textDirection === 'tbRl') return 'writing-mode:vertical-rl'
  if (textDirection === 'btLr') return 'writing-mode:sideways-lr'
  return null
}

/** td vertical-align replicated inside a cell wrapper box (block-axis alignment,
 *  matching the td's own logical behavior when the writing mode sat on it) */
export function cellVAlignGridCss(vAlign: string | null): string | null {
  if (vAlign === 'center') return 'display:grid;align-content:safe center'
  if (vAlign === 'bottom') return 'display:grid;align-content:safe end'
  return null
}

function tableCellSpec(tag: 'td' | 'th', node: PmNode): DOMOutputSpec {
  const attrs = tableCellHtml(node)
  const clip = node.attrs.clipHeightTwips as number | null
  const wm = cellWritingMode(node.attrs.textDirection as string | null)
  // 0 is a real clip height (padding/borders consume the whole exact row)
  if (clip == null) {
    if (!wm) return [tag, attrs, 0]
    // Word sizes the row from horizontal cells / trHeight and wraps rotated text
    // into the resulting cell height; the out-of-flow wrapper reproduces that
    // (in-flow, an unwrappable vertical line stretches the whole row group).
    // Rows with no other height source drop the wrapper back into flow via a
    // structural CSS :has() switch keyed on cell-vert-host (a rendered tr
    // attribute would go stale: ProseMirror reuses the tr when only children
    // change), see styles.css.
    attrs.class = attrs.class ? `${attrs.class} cell-vert-host` : 'cell-vert-host'
    const av = cellVAlignGridCss(node.attrs.vAlign as string | null)
    return [tag, attrs, ['div', { class: 'cell-vert', style: av ? `${wm};${av}` : wm }, 0]]
  }
  const clipStyle = cellClipStyle(node.attrs.vAlign, clip)
  return [
    tag,
    attrs,
    ['div', { class: 'cell-clip', style: wm ? `${clipStyle};${wm}` : clipStyle }, 0],
  ]
}

export type TableBordersAttr = Partial<
  Record<
    'top' | 'left' | 'bottom' | 'right' | 'insideH' | 'insideV',
    { style: string; szEighths?: number; color?: string }
  >
>

/**
 * Table-level w:tblBorders → CSS variables consumed by edge/inside cell rules
 * (--doc-b-t/r/b/l on edge cells beat the inside lines even when the frame is
 * explicitly none). Undeclared = no borders, matching Word's printed output.
 */
export function tableBordersCss(b: TableBordersAttr | null): string[] {
  if (!b) return []
  const styles: string[] = []
  const edge = { top: 't', right: 'r', bottom: 'b', left: 'l' } as const
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    styles.push(`--doc-b-${edge[side]}:${borderLineCss(b[side]) ?? 'none'}`)
  }
  styles.push(`--doc-b-h:${borderLineCss(b.insideH) ?? 'none'}`)
  styles.push(`--doc-b-v:${borderLineCss(b.insideV) ?? 'none'}`)
  // vertical line widths feed the cell text inset (styles.css)
  styles.push(
    `--doc-bw-l:${borderWidthPx(b.left)}px`,
    `--doc-bw-r:${borderWidthPx(b.right)}px`,
    `--doc-bw-v:${borderWidthPx(b.insideV)}px`,
  )
  // horizontal line snap deltas feed the row-height spacer (styles.css)
  styles.push(
    `--doc-bd-t:${borderSnapDeltaPx(b.top).toFixed(3)}px`,
    `--doc-bd-b:${borderSnapDeltaPx(b.bottom).toFixed(3)}px`,
    `--doc-bd-h:${borderSnapDeltaPx(b.insideH).toFixed(3)}px`,
  )
  // --dk-tb-* twins: the .page-dark cell rules read these instead (dark-page.ts)
  return styles.concat(dkTableBorders(styles))
}

/** half of the outer left+right borders: the collapsed table box spans them on top of
 *  the grid width; edge cells' own w:tcBorders straddle the outer gridlines the same way */
export function outerBorderPx(
  b: TableBordersAttr | null,
  edges?: { left: BorderLine[]; right: BorderLine[] },
): number {
  const side = (line: BorderLine, cells: BorderLine[] = []) =>
    Math.max(borderWidthPx(line), ...cells.map((c) => borderWidthPx(c)))
  return (side(b?.left, edges?.left) + side(b?.right, edges?.right)) / 2
}

type GridCell = {
  start: number
  end: number
  borders?: { left?: BorderLine; right?: BorderLine } | null
}

/** left border of the cells starting in grid column 0, right border of those ending in
 *  the last one; a row whose edge column is covered by a vertical span from above
 *  contributes nothing there (the spanning cell already did) */
function edgeBorders(rows: GridCell[][]): { left: BorderLine[]; right: BorderLine[] } {
  const cols = Math.max(0, ...rows.flatMap((r) => r.map((c) => c.end)))
  return {
    left: rows.flatMap((r) => r.filter((c) => c.start === 0).map((c) => c.borders?.left)),
    right: rows.flatMap((r) => r.filter((c) => c.end === cols).map((c) => c.borders?.right)),
  }
}

/** edge borders of a PM table; grid columns follow colspan/rowspan since convert.ts
 *  drops vMerge continuation cells from the row */
export function tableEdgeBorders(node: PmNode): { left: BorderLine[]; right: BorderLine[] } {
  const rows: GridCell[][] = []
  const busyUntil: number[] = []
  node.forEach((row, _offset, r) => {
    const cells: GridCell[] = []
    let col = 0
    row.forEach((cell) => {
      while ((busyUntil[col] ?? 0) > r) col++
      const span = Number(cell.attrs.colspan) || 1
      const rowspan = Number(cell.attrs.rowspan) || 1
      for (let c = col; c < col + span; c++) busyUntil[c] = r + rowspan
      cells.push({
        start: col,
        end: col + span,
        borders: cell.attrs.borders as GridCell['borders'],
      })
      col += span
    })
    rows.push(cells)
  })
  return edgeBorders(rows)
}

/** edge borders of a parsed table model (read-only render) under the same grid rule */
export function modelEdgeBorders(model: TableModel): { left: BorderLine[]; right: BorderLine[] } {
  return edgeBorders(
    model.rows.map((row) => {
      let col = 0
      return row.flatMap((cell) => {
        const start = col
        col += cell.colSpan ?? 1
        return cell.vMerge === 'continue' ? [] : [{ start, end: col, borders: cell.borders }]
      })
    }),
  )
}

/** Table-level w:tblCellMar → per-side --doc-cell-pad-* declarations; undeclared sides use Word defaults (0 top/bottom, 108 twips left/right) */
export function cellPadCss(
  mar: { top?: number; right?: number; bottom?: number; left?: number } | null,
): string[] {
  if (!mar) return []
  const px = (v: number | undefined, dflt: number) => cellPadPx(v ?? dflt)
  return [
    `--doc-cell-pad-t:${px(mar.top, 0)}`,
    `--doc-cell-pad-r:${px(mar.right, 108)}`,
    `--doc-cell-pad-b:${px(mar.bottom, 0)}`,
    `--doc-cell-pad-l:${px(mar.left, 108)}`,
  ]
}

/**
 * Margins of a start-aligned bidiVisual table: Word hangs it from the RIGHT
 * margin and measures w:tblInd from that side (negative indents push it into
 * the margin, over-wide tables spill left). widthExpr null = auto width.
 */
export function rtlStartMarginCss(widthExpr: string | null, indentPx: number): string[] {
  const indent = `${indentPx.toFixed(1)}px`
  if (!widthExpr) return ['margin-left:auto', `margin-right:${indent}`]
  const shift = indentPx < 0 ? `+ ${(-indentPx).toFixed(1)}px` : `- ${indent}`
  return [`margin-left:calc(var(--doc-content-w,100%) - ${widthExpr} ${shift})`]
}

export const DocTable = Node.create({
  name: 'docTable',
  group: 'block',
  content: 'docTableRow+',
  isolating: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      docxIndex: { default: null as number | null },
      colWidthsPct: { default: null as number[] | null },
      /** the w:tblGrid widths read from the file, so unresized columns save exactly */
      colWidthsTwips: { default: null as number[] | null },
      widthPx: { default: null as number | null },
      widthPct: { default: null as number | null },
      cellMar: { default: null as Record<string, number> | null },
      /** w:tblCellSpacing (twips, half the inter-cell gap) → CSS border-spacing */
      cellSpacingTwips: { default: null as number | null },
      /** table shading (tblPr w:shd), hex without '#' */
      tblFill: { default: null as string | null },
      cellMarEdited: { default: false },
      borders: { default: null as Record<string, unknown> | null },
      tblAlign: { default: null as string | null },
      tblFloat: { default: null as string | null },
      tblFloatSource: { default: null as string | null },
      tblFloatSuppressed: { default: false },
      tblFloatXTwips: { default: null as number | null },
      tblFloatYTwips: { default: null as number | null },
      tblFloatHorzAnchor: { default: null as string | null },
      tblFloatVertAnchor: { default: null as string | null },
      tblFloatXSpec: { default: null as string | null },
      tblFloatYSpec: { default: null as string | null },
      tblFloatDistance: { default: null as Record<string, number> | null },
      /** display-only measured width used to place right AutoFit floats */
      tblFloatWidthPx: { default: null as number | null },
      tblFloatEdited: { default: false },
      tblAutoFit: { default: 'fixed' as 'contents' | 'window' | 'fixed' },
      tblAutoFitEdited: { default: false },
      /** literal w:tblLayout fixed: declared widths hold, no fit-to-page narrowing */
      tblFixedLayout: { default: false },
      indentTwips: { default: null as number | null },
      tblStyleId: { default: null as string | null },
      tblLook: { default: null as Record<string, boolean> | null },
      tblLookEdited: { default: false },
      /** SDT shell JSON when the table is a content-control member (chrome hit-testing) */
      sdtShell: { default: null as string | null },
      /** RTL table (tblPr w:bidiVisual): columns right to left */
      bidiVisual: { default: false },
      /** alt text (tblPr w:tblCaption / w:tblDescription) */
      tblCaption: { default: null as string | null },
      tblDescription: { default: null as string | null },
      tblAltEdited: { default: false },
      originalStructure: { default: null as string | null },
      originalFormatting: { default: null as string | null },
      blockRevision: { default: null as Record<string, string> | null },
    }
  },
  parseHTML() {
    return [{ tag: 'table.doc-table' }, { tag: 'table' }]
  },
  renderHTML({ node }) {
    const attrs: Record<string, string> = { class: 'doc-table' }
    if (node.attrs.docxIndex !== null) attrs['data-idx'] = String(node.attrs.docxIndex)
    if (node.attrs.tblStyleId) attrs['data-tbl-style'] = String(node.attrs.tblStyleId)
    const autoFit = node.attrs.tblAutoFit as 'contents' | 'window' | 'fixed'
    // Imported auto-layout tables may carry a display-only expanded width from
    // the fidelity pass. Keep that measured grid until the user explicitly
    // chooses AutoFit Contents (the command clears widthPx).
    const displayAutoFit = autoFit === 'contents' && node.attrs.widthPx ? 'fixed' : autoFit
    attrs.class += ` doc-table-autofit-${displayAutoFit}`
    const tblFloated =
      !node.attrs.tblFloatSuppressed &&
      (node.attrs.tblFloat === 'left' || node.attrs.tblFloat === 'right')
    if (tblFloated) attrs.class += ` doc-table-float-${node.attrs.tblFloat}`
    if (node.attrs.bidiVisual) attrs.dir = 'rtl'
    const styles: string[] = []
    let centerMargin: string | null = null
    // --doc-content-w: per-block section content width (differing-width sections); defaults to the page content box
    const contentW = 'var(--doc-content-w,100%)'
    // bidiVisual start alignment (w:jc absent/left): the table hangs from the
    // RIGHT margin and w:tblInd mirrors to that side, spilling left when over-wide
    const rtlStart =
      node.attrs.bidiVisual === true &&
      !tblFloated &&
      node.attrs.tblAlign !== 'center' &&
      node.attrs.tblAlign !== 'right'
    const spillMargin = rtlStart ? 'var(--doc-margin-left,0px)' : 'var(--doc-margin-right,0px)'
    let widthExpr: string | null = null
    if (displayAutoFit === 'contents') styles.push('width:auto')
    // 'window' (w:tblLayout autofit with a full-width grid) and w:tblW type="pct"
    // are both percentages of the section's TEXT COLUMN, not of the canvas' padding
    // box: sections that disagree on margins/page width pad differently, so resolve
    // through --doc-content-w (set per block by sectionWidthSpecs; unset → the old %)
    else if (displayAutoFit === 'window') {
      widthExpr = contentW
      styles.push(`width:${widthExpr}`)
    } else if (node.attrs.widthPct) {
      widthExpr = `calc(${contentW} * ${Number(node.attrs.widthPct) / 100})`
      styles.push(`width:${widthExpr}`)
    }
    // Over-wide grids may spill into the page margins like Word/LO (clamping
    // them to the content box narrowed every column, wrapped cell text onto extra
    // lines and inflated PDF-converted documents by pages), but never past the paper:
    // centered tables spill both margins symmetrically (negative-margin centering —
    // auto margins resolve to 0 on overflow and would push the spill right only),
    // left-aligned ones spill right; indent comes out of the spill allowance
    else if (node.attrs.widthPx) {
      // the collapsed box also spans the outer half-borders (Word straddles the outer gridlines)
      const widthPx =
        Number(node.attrs.widthPx) +
        (node.attrs.cellSpacingTwips
          ? 0
          : outerBorderPx(node.attrs.borders as TableBordersAttr | null, tableEdgeBorders(node)))
      // w:tblLayout fixed holds the declared widths even past the paper edge (Word
      // clips there); narrowing to fit would rewrap every column (prod100 sas 045)
      const holdWidth = node.attrs.tblFixedLayout === true
      if (holdWidth) {
        widthExpr = `${widthPx}px`
        styles.push(`width:${widthExpr}`, 'max-width:none')
        if (node.attrs.tblAlign === 'center' && !tblFloated)
          centerMargin = `margin-left:calc((${contentW} - ${widthPx}px)/2)`
      } else if (node.attrs.tblAlign === 'center' && !tblFloated) {
        const paper = `calc(${contentW} + var(--doc-margin-left,var(--doc-margin-right,0px)) + var(--doc-margin-right,0px))`
        styles.push(`width:min(${widthPx}px,${paper})`)
        centerMargin = `margin-left:calc((${contentW} - min(${widthPx}px,${paper}))/2)`
      } else {
        // a negative w:tblInd moves the box into the left margin, so the same
        // amount is added back to the right-hand spill allowance
        const indented =
          !tblFloated && node.attrs.tblAlign !== 'right' && Number(node.attrs.indentTwips)
        const indentPx = indented ? Number(node.attrs.indentTwips) / 15 : 0
        const shift = indentPx < 0 ? `+ ${(-indentPx).toFixed(1)}px` : `- ${indentPx.toFixed(1)}px`
        const spill = indentPx
          ? `calc(${contentW} + ${spillMargin} ${shift})`
          : `calc(${contentW} + ${spillMargin})`
        widthExpr = `min(${widthPx}px,${spill})`
        styles.push(`width:${widthExpr}`)
      }
    }
    styles.push(...cellPadCss(node.attrs.cellMar as Record<string, number> | null))
    // w:tblCellSpacing: each cell contributes the value on its side, so the CSS
    // gap between cells is twice it; cells render individually boxed like Word
    if (node.attrs.cellSpacingTwips) {
      const gapPx = ((Number(node.attrs.cellSpacingTwips) * 2) / 15).toFixed(1)
      // separate borders sit whole inside each cell: no half-border to absorb
      styles.push(
        'border-collapse:separate',
        `border-spacing:${gapPx}px`,
        '--doc-bw-share:0',
        '--doc-bd-share:1',
      )
    }
    const tblFill = hexColor(node.attrs.tblFill)
    if (tblFill) {
      styles.push(`background-color:#${tblFill}`, dkBackground(`#${tblFill}`))
      {
        const ink = fillInk(tblFill)
        if (ink) attrs['data-ink'] = ink
      }
    }
    styles.push(...tableBordersCss(node.attrs.borders as TableBordersAttr | null))
    styles.push(
      ...tableRowEatCss(
        node.attrs.borders as TableBordersAttr | null,
        Boolean(node.attrs.cellSpacingTwips),
      ),
    )
    // w:tblpPr positioning supersedes w:jc / w:tblInd: alignment or indent
    // margins would override the float stylesheet's wrap gaps
    if (tblFloated) {
      const distance = (node.attrs.tblFloatDistance as Record<string, number> | null) ?? {}
      const px = (twips: unknown): number => (Number(twips) || 0) / 15
      const x = px(node.attrs.tblFloatXTwips)
      const y = px(node.attrs.tblFloatYTwips)
      // w:tblpY under vertAnchor="page"/"margin" is a position on the landing
      // page, not a flow offset (Word probe prod100r2/36: a missing vertAnchor
      // is text-relative). The pagination engine resolves the page-relative
      // target and applies the shift via --tblp-dy; flow CSS gets no margin.
      const vAnchor = node.attrs.tblFloatVertAnchor
      const ySpec = node.attrs.tblFloatYSpec as string | null
      const vSpec =
        ySpec === 'top' || ySpec === 'inside'
          ? 'top'
          : ySpec === 'bottom' || ySpec === 'outside'
            ? 'bottom'
            : ySpec === 'center'
              ? 'center'
              : null
      const pageRelV =
        (vAnchor === 'page' || vAnchor === 'margin') &&
        (node.attrs.tblFloatYTwips != null || vSpec !== null)
      if (pageRelV) {
        attrs['data-tblp-vy'] = (vSpec ? 0 : y).toFixed(1)
        attrs['data-tblp-vanchor'] = String(vAnchor)
        if (vSpec) attrs['data-tblp-vspec'] = vSpec
        styles.push('margin-top:var(--tblp-dy,0px)')
      }
      const top = pageRelV ? 0 : y + Math.max(0, px(distance.top))
      const bottom = Math.max(0, px(distance.bottom))
      const left = Math.max(0, px(distance.left))
      const right = Math.max(0, px(distance.right))
      if (top) styles.push(`margin-top:${top.toFixed(1)}px`)
      if (bottom) styles.push(`margin-bottom:${bottom.toFixed(1)}px`)
      // w:tblpX with horzAnchor="page" measures from the PAGE edge, not the
      // content box — subtract the left margin. And the offset is CLAMPED so
      // the table never hangs past the right content edge: unclamped
      // page-anchored captables rendered half off-page. Word keeps floats on
      // the page.
      const fromPageEdge = node.attrs.tblFloatHorzAnchor === 'page'
      const tblWidth = Number(node.attrs.widthPx) || Number(node.attrs.tblFloatWidthPx) || 0
      const xSpec = node.attrs.tblFloatXSpec as string | null
      const xExpr = fromPageEdge
        ? `calc(${x.toFixed(1)}px - var(--doc-margin-left,0px))`
        : `${x.toFixed(1)}px`
      if (node.attrs.tblFloat === 'left') {
        if (xSpec === 'center' && tblWidth > 0 && !node.attrs.widthPct) {
          styles.push(
            `margin-left:max(0px,calc((var(--doc-content-w,100%) - ${tblWidth.toFixed(1)}px) / 2))`,
          )
        } else if (xSpec === null && (x || fromPageEdge)) {
          // the right-edge cap never pulls a too-wide table left of the content box
          const capped =
            tblWidth > 0
              ? `min(${xExpr},max(0px,calc(var(--doc-content-w,100%) - ${tblWidth.toFixed(1)}px)))`
              : xExpr
          // a page-anchored X may reach into the left margin (Word draws cover
          // blocks flush with the paper edge); margin anchors stop at the content edge
          const floor = fromPageEdge ? 'calc(0px - var(--doc-margin-left,0px))' : '0px'
          styles.push(`margin-left:max(${floor},${capped})`)
        } else if (
          xSpec === null &&
          node.attrs.tblFloatHorzAnchor === 'margin' &&
          Number(node.attrs.indentTwips) < 0
        ) {
          // legacy cell-margin hang of a margin-anchored float (legacyIndentTable)
          styles.push(`margin-left:${(Number(node.attrs.indentTwips) / 15).toFixed(1)}px`)
        }
        if (right) styles.push(`margin-right:${right.toFixed(1)}px`)
      } else {
        if (left) styles.push(`margin-left:${left.toFixed(1)}px`)
        if (node.attrs.tblFloatXTwips != null && tblWidth > 0) {
          styles.push(
            `margin-right:max(0px,calc(var(--doc-content-w,100%) - ${xExpr} - ${tblWidth.toFixed(1)}px))`,
          )
        }
      }
    } else if (node.attrs.tblAlign === 'center') {
      if (centerMargin) styles.push(centerMargin)
      else styles.push('margin-left:auto', 'margin-right:auto')
    } else if (node.attrs.tblAlign === 'right') styles.push('margin-left:auto')
    else if (rtlStart) {
      styles.push(...rtlStartMarginCss(widthExpr, Number(node.attrs.indentTwips ?? 0) / 15))
    } else if (node.attrs.indentTwips) {
      styles.push(`margin-left:${(Number(node.attrs.indentTwips) / 15).toFixed(1)}px`)
    }
    // a suppressed text-anchored float with a negative w:tblpY still hangs that far
    // above its anchor paragraph in Word (cover logo strips reach into the top
    // margin), so the inline table keeps the lift as a negative top margin
    const suppressedTextY =
      node.attrs.tblFloatSuppressed && (node.attrs.tblFloatVertAnchor ?? 'text') === 'text'
        ? Number(node.attrs.tblFloatYTwips) || 0
        : 0
    const liftTwips = suppressedTextY < 0 ? -suppressedTextY : 0
    if (liftTwips > 0) {
      const lift = (liftTwips / 15).toFixed(1)
      styles.push(`margin-top:-${lift}px`)
      attrs['data-tblp-lift'] = lift
    } else if (suppressedTextY > 0) {
      // ... and a positive one keeps the table that far below its anchor
      styles.push(`margin-top:${(suppressedTextY / 15).toFixed(1)}px`)
    }
    if (styles.length > 0) attrs.style = styles.join(';')
    // A colgroup with normalized percentages defines the column grid whenever the
    // pct list matches the grid, so a table clamped to the content box compresses
    // its columns proportionally instead of overflowing via fixed td px widths.
    let firstRowCols = 0
    node.firstChild?.forEach((cell) => {
      firstRowCols += Number(cell.attrs.colspan) || 1
    })
    const rawPct = node.attrs.colWidthsPct as number[] | null
    if (displayAutoFit !== 'contents' && rawPct?.length) {
      // zero-width grid slots get a small floor, short grids pad with the average —
      // dropping the whole colgroup falls back to fixed-layout even splitting, which
      // is always worse than an approximate grid
      let pct = rawPct.map((w) => (w > 0 ? w : 0.5))
      const avg = pct.reduce((sum, w) => sum + w, 0) / pct.length
      while (pct.length < firstRowCols) pct.push(avg)
      let total = pct.reduce((sum, w) => sum + w, 0) || 100
      // percentages resolve against the table less its border-spacing, so the
      // gaps come out of the columns the way Word's saved grid holds them
      const spacing = Number(node.attrs.cellSpacingTwips)
      const widthTwips = Number(node.attrs.widthPx) * 15
      if (spacing > 0 && widthTwips > 0) {
        const shares = cellSpacingGridSharesTwips(pct.length, spacing)
        pct = pct.map((w, i) => Math.max(1, (w / total) * widthTwips - shares[i]))
        total = pct.reduce((sum, w) => sum + w, 0)
      }
      return [
        'table',
        attrs,
        [
          'colgroup',
          {},
          ...pct.map(
            (w) => ['col', { style: `width:${((w / total) * 100).toFixed(2)}%` }] as const,
          ),
        ],
        ['tbody', 0],
      ]
    }
    // the resize plugin previews drag widths on the table's first child, so a
    // table without a percentage grid still needs a (bare) colgroup there
    return ['table', attrs, ['colgroup', {}], ['tbody', 0]]
  },
  addNodeView() {
    return ({ node }) => {
      let current = node
      const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node))
      const table = dom as HTMLElement
      return {
        dom,
        contentDOM,
        update: (next) => {
          if (!next.sameMarkup(current)) return false
          current = next
          return true
        },
        // prosemirror-tables previews a column drag by writing px widths onto the
        // colgroup and table; without this ProseMirror treats that as foreign DOM
        // and redraws the table from the model on every mousemove (gladoffice#1156)
        ignoreMutation: (mutation) => {
          if (mutation.type === 'selection') return false
          const { target } = mutation
          if (target === table) return mutation.type === 'attributes'
          const colgroup = table.firstElementChild
          return colgroup?.tagName === 'COLGROUP' && colgroup.contains(target)
        },
      }
    }
  },
})

export const DocTableRow = Node.create({
  name: 'docTableRow',
  content: '(docTableCell | docTableHeader)+',
  addAttributes() {
    return {
      heightTwips: { default: null as number | null },
      heightRule: { default: null as 'atLeast' | 'exact' | null },
      repeatHeader: { default: false },
      repeatHeaderEdited: { default: false },
      /** w:cantSplit (the row may not break across pages) */
      cantSplit: { default: false },
      cantSplitEdited: { default: false },
      rawTrPr: { default: null as string | null },
      /** trPr w:ins/w:del row-level revision ({kind, author, ...} | null) */
      rowRevision: { default: null as Record<string, string> | null },
    }
  },
  parseHTML() {
    return [{ tag: 'tr' }]
  },
  renderHTML({ node }) {
    const h = node.attrs.heightTwips as number | null
    const rev = node.attrs.rowRevision as { kind?: string; author?: string } | null
    const attrs: Record<string, string> = {}
    const classes: string[] = []
    if (h) {
      const cellBorders: Array<Record<string, BorderLine> | null> = []
      const cellMars: CellMarTwips[] = []
      node.forEach((cell) => {
        if (cell.attrs.gridGap) return
        cellBorders.push(cell.attrs.borders as Record<string, BorderLine> | null)
        cellMars.push(cell.attrs.cellMar as CellMarTwips)
      })
      attrs.style = rowHeightCss(
        h,
        cellBorders,
        cellMars,
        node.attrs.heightRule as 'atLeast' | 'exact' | null,
      )
      if (node.attrs.heightRule === 'exact') classes.push('row-h-exact')
    }
    attrs['data-repeat-header'] = node.attrs.repeatHeader ? '1' : '0'
    attrs['data-cant-split'] = node.attrs.cantSplit ? '1' : '0'
    if (rev?.kind) {
      classes.push(`row-rev-${rev.kind}`)
      if (rev.author) attrs.title = rev.author
    }
    if (classes.length > 0) attrs.class = classes.join(' ')
    return ['tr', attrs, 0]
  },
})

export const DocTableCell = Node.create({
  name: 'docTableCell',
  content: '(docParagraph | docListItem | docNestedTable | docCellBoxes)+',
  isolating: true,
  addAttributes() {
    return tableCellAttrs
  },
  parseHTML() {
    return [{ tag: 'td' }]
  },
  renderHTML({ node }) {
    return tableCellSpec('td', node)
  },
})

export const DocTableHeader = Node.create({
  name: 'docTableHeader',
  content: '(docParagraph | docListItem | docNestedTable | docCellBoxes)+',
  isolating: true,
  addAttributes() {
    return tableCellAttrs
  },
  parseHTML() {
    return [{ tag: 'th' }]
  },
  renderHTML({ node }) {
    return tableCellSpec('th', node)
  },
})

/** Anchored shapes/textboxes inside a table cell (display-only): Word renders them
 *  in the cell and grows the row to hold them, so the wrapper takes the boxes'
 *  bottom extent as in-flow height (pagination then pushes the row like Word) */
export const DocCellBoxes = Node.create({
  name: 'docCellBoxes',
  atom: true,
  selectable: false,
  addAttributes() {
    return { boxes: { default: null as TextboxDisplay[] | null } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ node }) {
    return cellBoxesSpec((node.attrs.boxes as TextboxDisplay[] | null) ?? [])
  },
})

/** Nested table inside a cell: read-only atomic child table (editing the outer cell's text
 *  doesn't affect it; saving is byte-faithful via the outer table's originalXml, dropped on structural rebuild — matching old behavior) */
export const DocNestedTable = Node.create({
  name: 'docNestedTable',
  atom: true,
  selectable: false,
  addAttributes() {
    return { model: { default: null as TableModel | null } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ node }) {
    const model = node.attrs.model as TableModel | null
    if (!model?.rows?.length) return ['div', { class: 'doc-nested-table' }]
    return [
      'div',
      { class: 'doc-nested-table', contenteditable: 'false' },
      renderTableSpec(model, true),
    ]
  },
  // in-place cell editing: contenteditable island; on blur the text is committed back to the model attribute
  // (saving goes through the outer table's nested-text surgical patch; cells that themselves contain nested tables stay non-editable)
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node
      const dom = document.createElement('div')
      dom.className = 'doc-nested-table'
      dom.setAttribute('contenteditable', 'false')
      dom.addEventListener('paste', pasteIntoField)
      // only cells the user typed in are read back: the rendered text is not a
      // faithful encoding of the model (trailing empty paragraphs, tabs, breaks)
      const dirty = new Set<HTMLElement>()
      dom.addEventListener('input', (e) => {
        const td = (e.target as HTMLElement | null)?.closest?.('td')
        if (td) dirty.add(td)
      })

      /** this table's own td elements (excluding deeper nested-table td), ordered like the model's non-vMerge-continue cells */
      const ownTds = (): HTMLElement[] => {
        const root = dom.querySelector('table')
        if (!root) return []
        return Array.from(dom.querySelectorAll('td')).filter((td) => td.closest('table') === root)
      }

      const flatCells = (): TableCell[] => {
        const model = currentNode.attrs.model as TableModel | null
        const flat: TableCell[] = []
        model?.rows.forEach((row) =>
          row.forEach((cell) => {
            if (cell.vMerge !== 'continue') flat.push(cell)
          }),
        )
        return flat
      }

      const applyEditable = () => {
        const cells = flatCells()
        ownTds().forEach((td, i) => {
          const editable = editor.isEditable && cells[i] && !cells[i].nestedTables?.length
          td.setAttribute('contenteditable', editable ? 'true' : 'false')
        })
      }

      const render = () => {
        dom.replaceChildren()
        dirty.clear()
        const model = currentNode.attrs.model as TableModel | null
        if (model?.rows?.length) {
          const rendered = DOMSerializer.renderSpec(document, renderTableSpec(model, true) as never)
          dom.appendChild(rendered.dom)
        }
        applyEditable()
      }
      render()

      const commit = () => {
        const model = currentNode.attrs.model as TableModel | null
        if (!model) return
        const tds = ownTds()
        let k = 0
        let changed = false
        const rows = model.rows.map((row) =>
          row.map((cell) => {
            if (cell.vMerge === 'continue') return cell
            const td = tds[k++]
            if (!td || cell.nestedTables?.length || !dirty.has(td)) return cell
            const paras = tdParas(td)
            if (paras.join('\n') === cell.paras.join('\n')) return cell
            changed = true
            const next = { ...cell, paras }
            delete next.richParas
            return next
          }),
        )
        dirty.clear()
        if (!changed) return
        const pos = getPos()
        if (typeof pos !== 'number') return
        editor.view.dispatch(
          editor.view.state.tr.setNodeMarkup(pos, undefined, { model: { ...model, rows } }),
        )
      }

      const onFocusOut = (e: Event) => {
        const next = (e as FocusEvent).relatedTarget as HTMLElement | null
        if (next && dom.contains(next)) return
        commit()
      }
      dom.addEventListener('focusout', onFocusOut)
      window.addEventListener('ai-docs-commit-tables', commit)
      editor.on('update', applyEditable)

      return {
        dom,
        update: (n: PmNode) => {
          if (n.type.name !== 'docNestedTable') return false
          if (!n.eq(currentNode)) {
            currentNode = n
            render()
          } else {
            currentNode = n
          }
          return true
        },
        // edits stay in the DOM until the focusout commit; don't let ProseMirror re-parse them
        ignoreMutation: () => true,
        stopEvent: (event: Event) => {
          const target = event.target as HTMLElement | null
          return !!target?.closest?.('td[contenteditable="true"]')
        },
        destroy: () => {
          window.removeEventListener('ai-docs-commit-tables', commit)
          editor.off('update', applyEditable)
        },
      }
    }
  },
})

/** Delete only an explicitly selected whole table; leave cursors and partial cell selections alone. */
export function deleteSelectedWholeTable(
  state: EditorState,
  dispatch?: (transaction: Transaction) => void,
): boolean {
  const { selection } = state
  if (selection instanceof NodeSelection) {
    if (selection.node.type.spec.tableRole !== 'table') return false
    dispatch?.(state.tr.delete(selection.from, selection.to).scrollIntoView())
    return true
  }
  if (
    selection instanceof CellSelection &&
    selection.isRowSelection() &&
    selection.isColSelection()
  ) {
    return deleteTable(state, dispatch)
  }
  return false
}

/** transaction meta: document load/stream paths that must not get a trailing paragraph appended mid-stream */
export const TABLE_TRAILING_SKIP = 'tableTrailingSkip'

export const NativeTableSupport = Extension.create({
  name: 'nativeTableSupport',
  extendNodeSchema(extension) {
    if (extension.name === 'docTable') return { tableRole: 'table' }
    if (extension.name === 'docTableRow') return { tableRole: 'row' }
    if (extension.name === 'docTableCell') return { tableRole: 'cell' }
    if (extension.name === 'docTableHeader') return { tableRole: 'header_cell' }
    return {}
  },
  addKeyboardShortcuts() {
    const deleteWholeTable = () =>
      deleteSelectedWholeTable(this.editor.state, this.editor.view.dispatch)
    return {
      Tab: () => {
        const { view } = this.editor
        if (goToNextCell(1)(this.editor.state, view.dispatch)) return true
        // last cell: Word appends a row and moves into its first cell
        if (!isInTable(this.editor.state)) return false
        if (!addRowAfter(this.editor.state, view.dispatch)) return false
        return goToNextCell(1)(this.editor.state, view.dispatch)
      },
      'Shift-Tab': () => goToNextCell(-1)(this.editor.state, this.editor.view.dispatch),
      Backspace: deleteWholeTable,
      Delete: deleteWholeTable,
    }
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mouseup: (view) => {
              const resizeState = columnResizingPluginKey.getState(view.state) as
                { dragging?: unknown; activeHandle?: number } | undefined
              if (resizeState?.dragging == null) return false
              const handle = resizeState.activeHandle ?? -1
              if (handle < 0) return false
              // The resize plugin commits its final width in its window-level mouseup,
              // which runs after this handler and its microtasks; wait a macrotask so
              // the committed grid, not the previous drag frame, is constrained.
              window.setTimeout(() => {
                const raw = getComputedStyle(view.dom).getPropertyValue('--section-content-w')
                const maxWidth = Number.parseFloat(raw)
                if (Number.isFinite(maxWidth) && maxWidth > 0) {
                  constrainTableWidthAtCell(handle, maxWidth)(view.state, view.dispatch)
                }
              }, 0)
              return false
            },
          },
        },
      }),
      tableColumnDrag(),
      columnResizing({ View: null, cellMinWidth: 40, lastColumnResizable: true }),
      tableEditing({ allowTableNodeSelection: true }),
      // Word never ends a body with a table: without a paragraph below it the
      // caret can never leave the table (public issue #266)
      new Plugin({
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null
          // undo/redo restore what the user had; appending would also wipe the redo stack
          if (transactions.some((tr) => tr.getMeta(TABLE_TRAILING_SKIP) || tr.getMeta('history$')))
            return null
          if (newState.doc.lastChild?.type.name !== 'docTable') return null
          // only when this edit made the table last: imported bodies that already
          // end with a table stay byte-identical on unrelated edits
          if (oldState.doc.lastChild?.type.name === 'docTable') return null
          return newState.tr
            .insert(newState.doc.content.size, newState.schema.nodes.docParagraph.create())
            .setMeta(TRACK_IGNORE, true)
        },
      }),
    ]
  },
})
