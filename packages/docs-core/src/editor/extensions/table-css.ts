// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { DOMOutputSpec, Node as PmNode } from '@tiptap/pm/model'
import { textAlignDecl } from '../text-effects'
import { htmlSpanAttr } from '../html-inert'
import { pasteReader } from '../paste-source'
import { hexColor } from '../text-color'
import {
  effectiveCellBorders,
  effectiveCellFill,
  type CellBorders,
  type StyleAlign,
  type TableModel,
} from '@gladoffice/docx-engine'
import {
  type BorderLine,
  borderDrawnPx,
  borderTruePx,
  cellDiagonalCss,
  cellPadPx,
} from '../border-metrics'
import { borderLineCss } from '../hf-dom'
import { PAST_SECTION } from '../para-frame'
import { DK_SIDE, dkBackground, dkBorder, dkColor, dkTableBorders } from '../dark-page'
import { fillInk } from '../shading-ink'
import { cssFill } from '../text-color'

const LINE = { style: 'single', szEighths: 4, color: 'auto' }
/** Word's borders of a new table: what a save writes for a table that names none. */
export const GRID_BORDERS = {
  top: LINE,
  bottom: LINE,
  left: LINE,
  right: LINE,
  insideH: LINE,
  insideV: LINE,
}

/** A pasted table asks for lines by its `border` attribute, unless its own style does; one
 *  copied in another GladOffice window has them in `tableBordersCss`. */
export const pastedGrid = ({ border, style }: HTMLTableElement): boolean =>
  (Number(border) > 0 && !/border\s*:/i.test(style.cssText)) ||
  /--doc-b-[trblhv]:\s*(?!none)\S/.test(style.cssText)

export const tableCellAttrs = {
  vAlign: { default: null as string | null },
  borders: {
    default: null as Record<string, unknown> | null,
    parseHTML: (cell: HTMLElement) => pasteReader.cellBorders(cell),
  },
  rawTcPr: { default: null as string | null },
  /** the block, row and cell of the opened file it was read as (convert/cell-writer.ts) */
  // '' for a cell made empty beside another: it has none, and nobody rewrote it
  cellPlace: { default: null as string | null },
  /** the places of the cells merged into it (merged-cells.ts) */
  cellMerged: { default: null as string[] | null },
  /** tcPr w:cellIns/w:cellDel cell revision ({kind, author, ...} | null) */
  cellRevision: { default: null as Record<string, string> | null },
  prChange: { default: null as object | null },
  cellMar: { default: null as Record<string, number> | null },
  /** display-only: drawn px of the collapsed left/right lines incl. a neighbour's (convert.ts) */
  collapsedBw: { default: null as Record<string, number> | null },
  textDirection: { default: null as string | null },
  /** w:noWrap (tri-state: null = as parsed) */
  noWrap: { default: null as boolean | null },
  /** display-only: the autofit table cannot hold the noWrap line, so it wraps (convert) */
  noWrapSpill: { default: false },
  /** textDirection / cellMar / noWrap were edited: save writes them from the attrs */
  tcPrEdited: { default: false },
  /** inner clip-box height (twips) when the row is hRule="exact" (computed in convert.ts) */
  clipHeightTwips: { default: null as number | null },
  /** display placeholder for the row's w:gridBefore/w:gridAfter columns (borderless, not saved as w:tc) */
  gridGap: { default: false },
  colspan: { default: 1, parseHTML: htmlSpanAttr('colspan') },
  rowspan: { default: 1, parseHTML: htmlSpanAttr('rowspan') },
  colwidth: { default: null as number[] | null },
  fill: {
    default: null as string | null,
    parseHTML: (cell: HTMLElement) => cssFill(cell, cell.getAttribute('bgcolor') ?? ''),
  },
  /** the sides of `cellMar` that the table style gives: as the look below, never saved */
  styleCellMar: { default: null as Record<string, number> | null },
  /** the table style's look of this cell: drawn under its own, never saved */
  styleFill: { default: null as string | null },
  styleBorders: { default: null as CellBorders | null },
  styleAlign: { default: null as StyleAlign | null },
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
  const cellBorders = cellLines(node)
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
  const cellFill = hexColor(effectiveCellFill(node.attrs))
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
    // each paragraph carries its own side; one without takes the style's, not its neighbours'
    node.attrs.styleAlign
      ? `text-align:${node.attrs.styleAlign}`
      : node.attrs.align
        ? textAlignDecl(String(node.attrs.align))
        : '',
    node.attrs.noWrap && !node.attrs.noWrapSpill ? 'white-space:nowrap' : '',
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

export function tableCellSpec(tag: 'td' | 'th', node: PmNode): DOMOutputSpec {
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

/** the lines a cell node shows: its own, else its table style's */
export const cellLines = (cell: PmNode): CellBorders | null =>
  effectiveCellBorders(cell.attrs) ?? null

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
        borders: cellLines(cell),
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
        return cell.vMerge === 'continue'
          ? []
          : [{ start, end: col, borders: effectiveCellBorders(cell) }]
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
  if (!widthExpr) return ['margin-left:auto', `margin-right:calc(${indent} + ${PAST_SECTION})`]
  const shift = indentPx < 0 ? `+ ${(-indentPx).toFixed(1)}px` : `- ${indent}`
  return [`margin-left:calc(var(--doc-content-w,100%) - ${widthExpr} ${shift})`]
}
