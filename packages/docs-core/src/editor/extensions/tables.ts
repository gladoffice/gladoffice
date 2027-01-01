// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension, Node } from '@tiptap/core'
import { DOMSerializer, type Node as PmNode } from '@tiptap/pm/model'
import { NodeSelection, Plugin, type EditorState, type Transaction } from '@tiptap/pm/state'
import {
  CellSelection,
  columnResizing,
  columnResizingPluginKey,
  deleteTable,
  goToNextCell,
  isInTable,
  tableEditing,
} from '@tiptap/pm/tables'
import type { Decoration } from '@tiptap/pm/view'
import { wordNow } from '@gladoffice/platform/wall-time'
import { showToast } from '@gladoffice/ui/toast-bus'
import { t } from '../../i18n/locale'
import { hexColor } from '../text-color'
import type { TableCell, TableModel, TextboxDisplay } from '@gladoffice/docx-engine'
import { dkBackground } from '../dark-page'
import { fillInk } from '../shading-ink'
import { PAST_SECTION } from '../para-frame'
import { TRACK_IGNORE } from '../revisions'
import {
  protectedHasFormatRevision,
  REVISION_ORIGINAL_SPEC,
  revisionDisplayState,
} from '../revision-view'
import { cellSpacingGridSharesTwips } from '../convert'
import { countOpenText } from '../active-editor'
import { cellTexts, withoutPictures } from '../convert/pm-table-model'
import { insertRowsOrColumns } from '../table-ops'
import { constrainTableWidthAtCell } from '../table-sizing'
import { tableColumnDrag } from '../table-column-drag'
import { cellBoxesSpec, renderTableSpec } from '../protected-render'
import { pasteIntoField, tdBlocks, tdParas } from './protected-editing'
import { holdsChanges, isShown, loadNestedReview, nestedReview } from '../nested-review'
import {
  GRID_BORDERS,
  pastedGrid,
  tableCellAttrs,
  cellLines,
  tableRowEatCss,
  type CellMarTwips,
  rowHeightCss,
  tableCellSpec,
  type TableBordersAttr,
  tableBordersCss,
  outerBorderPx,
  tableEdgeBorders,
  cellPadCss,
  rtlStartMarginCss,
} from './table-css'
export {
  borderWidthPx,
  borderSnapDeltaPx,
  bdDeltaCss,
  tableRowEatCss,
  rowHeightCss,
  cellClipStyle,
  cellWritingMode,
  cellVAlignGridCss,
  tableBordersCss,
  outerBorderPx,
  tableEdgeBorders,
  modelEdgeBorders,
  cellPadCss,
  rtlStartMarginCss,
} from './table-css'
export type { CellMarTwips, TableBordersAttr } from './table-css'

/** the columns of the grid, as the first row has them */
const columnsOf = (table: PmNode) =>
  table.firstChild?.children.reduce((n, { attrs }) => n + (Number(attrs.colspan) || 1), 0) ?? 0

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
      borders: {
        default: null as Record<string, unknown> | null,
        parseHTML: (table: HTMLTableElement) => (pastedGrid(table) ? GRID_BORDERS : null),
      },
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
      /** display only: an autofit table drawn at the grid Word saved, until AutoFit is chosen */
      tblDrawFixed: { default: false },
      /** the file's table has none of its own: `borders` are its style's, drawn, never saved */
      noOwnBorders: {
        default: false,
        // a save would give a pasted table lines the page does not show
        parseHTML: (table: HTMLTableElement) => !pastedGrid(table),
      },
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
      /** per-row signatures as read (tableRowSignatures), for the rows a save can patch */
      originalRows: { default: null as string[] | null },
      blockRevision: { default: null as Record<string, string> | null },
      prChange: { default: null as object | null },
      // the raw w:tblPr stays in the file's block, so the save settles its change
      tblPrSettled: { default: null as 'accept' | 'reject' | null },
    }
  },
  parseHTML() {
    return [{ tag: 'table.doc-table' }, { tag: 'table' }]
  },
  renderHTML({ node }) {
    const attrs: Record<string, string> = { class: 'doc-table' }
    if (node.attrs.docxIndex !== null) attrs['data-idx'] = String(node.attrs.docxIndex)
    if (node.attrs.tblStyleId) attrs['data-tbl-style'] = String(node.attrs.tblStyleId)
    if (node.attrs.tblLook?.firstRow === false) attrs['data-no-header-row'] = ''
    const autoFit = node.attrs.tblAutoFit as 'contents' | 'window' | 'fixed'
    // Imported auto-layout tables may carry a display-only expanded width from
    // the fidelity pass. Keep that measured grid until the user explicitly
    // chooses AutoFit Contents (the command clears widthPx).
    const displayAutoFit =
      (autoFit === 'contents' && node.attrs.widthPx) ||
      (node.attrs.tblDrawFixed && !node.attrs.tblAutoFitEdited)
        ? 'fixed'
        : autoFit
    attrs.class += ` doc-table-autofit-${displayAutoFit}`
    const tblFloated =
      !node.attrs.tblFloatSuppressed &&
      (node.attrs.tblFloat === 'left' || node.attrs.tblFloat === 'right')
    if (tblFloated) attrs.class += ` doc-table-float-${node.attrs.tblFloat}`
    // w:tblLayout fixed: Word wraps its cells at their columns even under w:noWrap (styles-tables.css)
    if (node.attrs.tblFixedLayout === true) attrs['data-fixed-layout'] = '1'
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
    // a floating table rendered in flow (no room beside it) keeps its numeric
    // w:tblpX like Word: from the paper edge for horzAnchor="page", else from
    // the text column; it may reach into the left margin, never off the paper
    const fx = Number(node.attrs.tblFloatXTwips)
    const inFlowX =
      node.attrs.tblFloatSuppressed === true &&
      !node.attrs.tblFloatXSpec &&
      node.attrs.tblFloatXTwips != null &&
      Number.isFinite(fx) &&
      (fx !== 0 || node.attrs.tblFloatHorzAnchor === 'page')
        ? node.attrs.tblFloatHorzAnchor === 'page'
          ? `calc(${(fx / 15).toFixed(1)}px - var(--doc-margin-left,0px))`
          : `${(fx / 15).toFixed(1)}px`
        : null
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
        const spill = inFlowX
          ? `calc(${contentW} + ${spillMargin} - (${inFlowX}))`
          : indentPx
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
      if (bottom) styles.push(`--tblp-bottom:${bottom.toFixed(1)}px`)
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
            `margin-right:max(${PAST_SECTION},calc(100% - ${xExpr} - ${tblWidth.toFixed(1)}px))`,
          )
        }
      }
    } else if (inFlowX) {
      styles.push(`margin-left:max(calc(0px - var(--doc-margin-left,0px)),${inFlowX})`)
    } else if (node.attrs.tblAlign === 'center') {
      if (centerMargin) styles.push(centerMargin)
      else {
        styles.push('margin-left:auto', 'margin-right:auto', `left:calc(${PAST_SECTION}/-2)`)
        attrs.class += ' doc-table-centered'
      }
    } else if (node.attrs.tblAlign === 'right')
      styles.push('margin-left:auto', `margin-right:${PAST_SECTION}`)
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
    const firstRowCols = columnsOf(node)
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
    return ({ node, decorations }) => {
      let current = node
      const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node))
      const table = dom as HTMLElement
      const cols = table.querySelectorAll('col')
      const sizeGrid = (decos: readonly Decoration[]) => {
        const vertical = decos.some((d) => d.spec.vertical)
        if (!cols.length || vertical === !!cols[0].style.height) return
        const height = table.style.width.replaceAll('--doc-content-w', '--col-w')
        table.style.setProperty('height', vertical ? height : '', 'important')
        for (const col of cols) col.style.height = vertical ? col.style.width : ''
      }
      sizeGrid(decorations)
      return {
        dom,
        contentDOM,
        update: (next, decos) => {
          // the drawn <col>s are those of the columns it was built with
          if (!next.sameMarkup(current) || columnsOf(next) !== columnsOf(current)) return false
          current = next
          sizeGrid(decos)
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
  // A row covered entirely by rowspans has no cells of its own.
  content: '(docTableCell | docTableHeader)*',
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
      prChange: { default: null as object | null },
      /** display-only (convert.ts): a merged cell from a row above ends in this exact row;
       *  Word grows this row, not the others, when the merged cell's text is taller */
      vMergeEnd: { default: false },
      /** the row of the opened table it was read as (openedRows) */
      rowSource: { default: null as number | null },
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
    // an exact row closing a merged group drops its CSS height: its own cells' clip boxes
    // hold the exact height, and a fixed height would make the browser share the merged
    // cell's excess among all the group's rows (docs-word-fidelity.md §9)
    const growsForMerge = node.attrs.vMergeEnd === true && node.attrs.heightRule === 'exact'
    if (h && !growsForMerge) {
      const cellBorders: Array<ReturnType<typeof cellLines>> = []
      const cellMars: CellMarTwips[] = []
      node.forEach((cell) => {
        if (cell.attrs.gridGap) return
        cellBorders.push(cellLines(cell))
        cellMars.push(cell.attrs.cellMar as CellMarTwips)
      })
      attrs.style = rowHeightCss(
        h,
        cellBorders,
        cellMars,
        node.attrs.heightRule as 'atLeast' | 'exact' | null,
      )
    }
    if (h && node.attrs.heightRule === 'exact') classes.push('row-h-exact')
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
    return { boxes: { default: null as TextboxDisplay[] | null }, cellSource: { default: null } }
  },
  parseHTML() {
    return []
  },
  renderHTML({ node }) {
    return cellBoxesSpec((node.attrs.boxes as TextboxDisplay[] | null) ?? [])
  },
})

/** What typing in place would lose: tables in the cell, tracked changes of format, and other ones
 *  until what compares the typed text with them has loaded. */
const holdsMore = (cell: TableCell): boolean =>
  !!cell.nestedTables?.length ||
  !!cell.richParas?.some((p) => p.pPrChange || p.runs.some((run) => run.rPrChange)) ||
  (!nestedReview.changes && holdsChanges(cell))

/** What a typed line would hold as its text alone, though the page shows it as the text. */
const holdsMarks = ({ richParas }: TableCell): boolean =>
  !!richParas?.some(({ runs }) => runs.some((run) => run.noteRef || run.math || run.ruby))

const picturesOf = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLImageElement>('img.doc-inline-img')).filter(
    (img) => !img.closest('.doc-cell-boxes'),
  )
/** the pictures of each cell of a nested table as drawn */
const drawnPictures = new WeakMap<Element, HTMLImageElement[]>()

/** the pictures drawn in a cell that are not in it any more */
const missingFrom = (td: HTMLElement): HTMLImageElement[] =>
  (drawnPictures.get(td) ?? []).filter((img) => img.closest('td') !== td)

/** the cell or field a picture was put into on the page alone: the file does not have it there */
function unsavedIn(img: HTMLImageElement): HTMLElement | null {
  const field = img.closest<HTMLElement>('td, .doc-cell-boxes, [contenteditable="true"]')
  const drawn = field && drawnPictures.get(field)
  const isUnsaved = drawn
    ? !drawn.includes(img)
    : field?.matches('[contenteditable="true"]:not(.ProseMirror)')
  return isUnsaved ? field : null
}

/** where a picture gone from its cell may be now: the page shows the same one there, unsaved. A
 *  cell may be drawn anew since, without it, but still tells what it showed then; a field does not */
const movedTo = new WeakMap<HTMLImageElement, HTMLElement>()
function isMoved({ src }: HTMLImageElement, to?: HTMLElement): boolean {
  if (!to) return false
  const shown = [...to.querySelectorAll('img')]
  return !drawnPictures.has(to) || shown.some((img) => img.src === src && unsavedIn(img))
}
/** while a picture is dragged it can be in no cell at all: none counts as deleted */
let isDragging = false

function noteMoved(from?: HTMLElement[]): void {
  const tds = from ?? [...document.querySelectorAll<HTMLElement>('.doc-nested-table td')]
  for (const img of tds.flatMap(missingFrom)) {
    if (isMoved(img, movedTo.get(img))) continue
    const same = [...document.images].find((other) => other.src === img.src && unsavedIn(other))
    if (same) movedTo.set(img, unsavedIn(same)!)
  }
}
function endDrag(): void {
  noteMoved()
  isDragging = false
}
function startDrag(): void {
  isDragging = true
  // the drag's own end does not come when the browser moved the element it began on
  for (const type of ['dragend', 'pointerdown', 'keydown'])
    window.addEventListener(type, endDrag, { capture: true, once: true })
}

/** Nested table inside a cell: read-only atomic child table (editing the outer cell's text
 *  doesn't affect it; saving is byte-faithful via the outer table's originalXml, dropped on structural rebuild — matching old behavior) */
export const DocNestedTable = Node.create({
  name: 'docNestedTable',
  atom: true,
  selectable: false,
  addAttributes() {
    return {
      model: { default: null as TableModel | null },
      /** where the opened file has it: settling its tracked changes and the save find it by this */
      place: { default: null as string | null },
    }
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
  // (saving goes through the outer table's nested-text surgical patch; cells that hold more than text (holdsMore, holdsMarks) stay non-editable)
  addNodeView() {
    return ({ node, editor, getPos }) => {
      let currentNode = node
      let drawnOriginal =
        revisionDisplayState.mode === 'original' && protectedHasFormatRevision(node.attrs)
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

      // the first click alone, as a double click is one attempt; none after a selection to copy
      dom.addEventListener('click', ({ target, detail }) => {
        if (!editor.isEditable || detail > 1 || !getSelection()?.isCollapsed) return
        const tds = ownTds()
        const at = tds.findIndex((own) => own.contains(target as HTMLElement))
        if (tds[at]?.getAttribute('contenteditable') === 'false')
          showToast(t(holdsMore(flatCells()[at]!) ? 'ribbonCellLocked' : 'ribbonCellMarks'), 'info')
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

      dom.addEventListener('dragstart', startDrag)
      /** the runs whose pictures were deleted from the `td` of `cell`: in doubt one stays */
      const deletedFrom = (cell: TableCell, td: HTMLElement): number[] => {
        const own = drawnPictures.get(td) ?? []
        const places = (cell.richParas ?? cell.typedOver ?? [])
          .flatMap(({ runs }) => runs)
          .flatMap(({ image }, i) => (image?.dataUrl && !image.rule ? [i] : []))
        if (isDragging || !dom.isConnected || places.length !== own.length) return []
        const missing = missingFrom(td)
        return places.filter(
          (_, i) => missing.includes(own[i]!) && !isMoved(own[i]!, movedTo.get(own[i]!)),
        )
      }
      const withoutDeleted = (cell: TableCell, gone: number[]): TableCell => {
        const held = cell.richParas ? 'richParas' : 'typedOver'
        return {
          ...cell,
          [held]: withoutPictures(cell[held], gone),
          gonePictures: [...(cell.gonePictures ?? []), ...gone],
        }
      }

      const applyEditable = () => {
        const cells = flatCells()
        ownTds().forEach((td, i) => {
          const editable =
            editor.isEditable && cells[i] && !holdsMore(cells[i]) && !holdsMarks(cells[i])
          td.setAttribute('contenteditable', editable ? 'true' : 'false')
        })
      }

      // A join can leave the empty destination's div around the incoming runs.
      const drawn = new WeakMap<globalThis.Node, number[]>()
      const sourcesOf = (block: HTMLElement) => {
        const sources = new Set<number>()
        const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
        for (let text = texts.nextNode(); text; text = texts.nextNode()) {
          if (!text.textContent) continue
          let node = text
          while (node !== block && !drawn.has(node)) node = node.parentNode!
          for (const source of drawn.get(node) ?? []) sources.add(source)
        }
        return sources.size ? [...sources] : (drawn.get(block) ?? [])
      }

      const render = () => {
        dom.replaceChildren()
        dirty.clear()
        const model = currentNode.attrs.model as TableModel | null
        if (model?.rows?.length) {
          const rendered = DOMSerializer.renderSpec(document, renderTableSpec(model, true) as never)
          dom.appendChild(rendered.dom)
        }
        for (const td of dom.querySelectorAll('td')) drawnPictures.set(td, picturesOf(td))
        const cells = flatCells()
        ownTds().forEach((td, i) => {
          tdBlocks(td)?.forEach((block, j) => {
            const sources = cells[i]!.lineSources?.[j] ?? [j]
            drawn.set(block, sources)
            const nodes = document.createTreeWalker(block, NodeFilter.SHOW_ALL)
            while (nodes.nextNode()) drawn.set(nodes.currentNode, sources)
          })
        })
        applyEditable()
        if (cells.some(holdsChanges)) prepare()
      }
      const prepare = () =>
        void loadNestedReview().then(applyEditable, () => {
          // offline before it was ever loaded: such a cell stays closed, others go unrecorded with a notice
        })
      dom.addEventListener('focusin', prepare)
      render()

      const { commit, settle } = countOpenText(dom, () => {
        // before a cell is drawn anew
        noteMoved(isDragging ? undefined : ownTds())
        const model = currentNode.attrs.model as TableModel | null
        if (!model) return
        const tds = ownTds()
        let k = 0
        let typed = false
        let changed = false
        const { enabled, author } = editor.storage.trackChanges
        const by = enabled ? { author, date: wordNow() } : null
        const rows = model.rows.map((row) =>
          row.map((cell) => {
            if (cell.vMerge === 'continue') return cell
            const td = tds[k++]
            if (!td || cell.nestedTables?.length) return cell
            // also in a cell not typed in now: one moved out of it may be deleted where it went
            const isRecorded = enabled || cell.typedRuns || holdsChanges(cell)
            const changes = isRecorded ? nestedReview.changes : undefined
            const gone = deletedFrom(cell, td)
            const left = !gone.length
              ? cell
              : changes && cell.richParas
                ? changes.withoutPictures(cell, gone, by)
                : withoutDeleted(cell, gone)
            if (!dirty.has(td)) {
              changed ||= left !== cell
              return left
            }
            const blocks = tdBlocks(td)
            const paras = tdParas(td, blocks)
            const lineSources = blocks?.map(sourcesOf)
            const sameLines = lineSources?.every(
              (sources, j) =>
                JSON.stringify(sources) === JSON.stringify(cell.lineSources?.[j] ?? [j]),
            )
            const isSame = JSON.stringify(paras) === JSON.stringify(cellTexts(cell))
            // text a view hides counts with the recorder alone
            if (sameLines !== false && isSame && !(changes && holdsChanges(cell))) {
              changed ||= left !== cell
              return left
            }
            if (changes) {
              const sources = lineSources ?? paras.map((_, j) => (j ? [] : [0]))
              const recorded = changes.typedCell(left, paras, sources, by, isShown)
              if (recorded) {
                changed ||= recorded !== cell
                return recorded
              }
            }
            typed = true
            const next = {
              ...left,
              paras,
              lineSources,
              typedOver: left.richParas ?? left.typedOver,
            }
            delete next.richParas
            return next
          }),
        )
        dirty.clear()
        if (!typed && !changed) return
        const pos = getPos()
        if (typeof pos !== 'number') return
        const { state } = editor
        editor.view.dispatch(state.tr.setNodeAttribute(pos, 'model', { ...model, rows }))
        const track = editor.storage.trackChanges
        if (typed && editor.state.doc !== state.doc && track.enabled && !track.warnedNested) {
          track.warnedNested = true
          showToast(t('ribbonNestedUntracked'), 'info')
        }
      })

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
        update: (n: PmNode, decorations: readonly Decoration[]) => {
          if (n.type.name !== 'docNestedTable') return false
          // its runs draw the markup view they were rendered in (textSpanSpec)
          const original = decorations.some((d) => d.spec[REVISION_ORIGINAL_SPEC])
          if (!n.eq(currentNode) || original !== drawnOriginal) {
            drawnOriginal = original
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
          settle()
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
        if (!insertRowsOrColumns(1, 'below', 0)(this.editor.state, view.dispatch)) return false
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
