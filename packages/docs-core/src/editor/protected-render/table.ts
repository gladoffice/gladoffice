// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  cssAutoLineMult,
  cssFontFamily,
  cssRunFontFamily,
  cssGridLineBase,
  cssGridSpacingPt,
  cssLineHeight,
  isCjkFontName,
  lineHeightFactor,
  paraLineFactorCss,
  runsLineFactor,
  strutFontCss,
  textHasHangul,
  WORD_AUTO_SPACING_PT,
  SPACE_ONLY_RE,
} from '../../line-metrics'
import { DK_SIDE, dkBackground, dkBorder, dkColor } from '../dark-page'
import { fillInk } from '../shading-ink'
import type { Run, TableModel, TableParagraph, TextboxDisplay } from '@gladoffice/docx-engine'
// the defining modules, not the extensions index: pictures.ts reaches this file, and a bundle
// that enters that cycle there (the CLI's esbuild split) ran the index before pictures.ts
import type { DomSpec } from '../extensions/block-attrs'
import {
  type TableBordersAttr,
  bdDeltaCss,
  cellClipStyle,
  borderWidthPx,
  cellPadCss,
  modelEdgeBorders,
  outerBorderPx,
  cellVAlignGridCss,
  cellWritingMode,
  rowHeightCss,
  rtlStartMarginCss,
  tableBordersCss,
  tableRowEatCss,
} from '../extensions/table-css'
import { borderLineCss } from '../hf-dom'
import {
  cellClipTwips,
  cellSpacingGridSharesTwips,
  collapsedCellBw,
  inferredBidi,
} from '../convert'
import { cellPadPx } from '../border-metrics'
import { padSegments, runSpansWithPads, renderTextboxSpec } from './textbox'

/** Max explicit run size (half-points, plus uniformity) when every run declares one (blockAttrs' strut rule). */
export function runStrutHalfPoints(runs: Run[]): { halfPoints: number; uniform: boolean } | null {
  let max: number | null = null
  let min: number | null = null
  for (const run of runs) {
    if (SPACE_ONLY_RE.test(run.text)) continue
    if (run.sizeHalfPoints == null) return null
    max = Math.max(max ?? 0, run.sizeHalfPoints)
    min = Math.min(min ?? Infinity, run.sizeHalfPoints)
  }
  return max === null ? null : { halfPoints: max, uniform: max === min }
}

/** Run[] port of extensions' paraDeclaredFontFamily (strut face follows the runs). */
export function runsDeclaredFontFamily(runs: Run[]): string | null {
  let first: string | null = null
  for (const run of runs) {
    const ea = run.font || null
    const ascii = run.fontAscii || null
    if (!ea && !ascii) return null
    first ??= cssRunFontFamily(ascii, ea)
  }
  return first
}

/**
 * Cell paragraph block: run-size strut + line factor + explicit line spacing,
 * mirroring the main renderer's blockAttrs. Without it the cell inherits
 * .doc-page's line height as a computed px value (body font size), inflating
 * every line whose runs are smaller. Block divs keep innerText's
 * one-\n-per-paragraph semantics that cell edit write-back depends on.
 */
function cellParaSpec(
  content: unknown[],
  text: string,
  runs: Run[] | null,
  fmt?: TableParagraph,
  markHidden = false,
): DomSpec {
  const styles: string[] = []
  // explicit per-paragraph direction (same rule as the editor's blockAttrs):
  // a bidiVisual table's dir="rtl" mirrors columns but must not reorder cell text
  styles.push(fmt?.bidi || inferredBidi(fmt, runs ?? undefined) ? 'direction:rtl' : 'direction:ltr')
  // a space-only paragraph is sized by its mark like an empty one (Word probe 2026-09-11)
  const markSized = !text || SPACE_ONLY_RE.test(text)
  if (!markSized) {
    // Korean cells break at spaces like Word (same rule as the editor's blockAttrs)
    if (textHasHangul(text) && fmt?.wordWrap !== false) {
      styles.push('word-break:keep-all', 'overflow-wrap:anywhere')
    }
    styles.push(`--doc-line-factor:${runs ? runsLineFactor(runs, text) : paraLineFactorCss(text)}`)
    const fam = runs ? runsDeclaredFontFamily(runs) : null
    if (fam) styles.push(`font-family:${fam}`)
    const strut = runs ? runStrutHalfPoints(runs) : null
    if (strut) styles.push(...strutFontCss(strut))
  }
  // a picture-only paragraph is exactly the image tall (no strut/descender
  // slack), like the body image block
  const pictureOnly = !text && !!runs?.some((r) => r.image && !r.image.rule)
  // w:hideMark: the cell's last mark does not size the row (docs-word-fidelity.md, 9)
  styles.push(
    pictureOnly || (markHidden && markSized)
      ? 'line-height:0'
      : `line-height:${cssLineHeight(fmt?.lineRule, fmt?.lineRawTwips, fmt?.lineSpacing) ?? cssGridLineBase()}`,
  )
  const cellMult = cssAutoLineMult(fmt?.lineRule, fmt?.lineRawTwips, fmt?.lineSpacing)
  if (cellMult && cellMult !== 1) styles.push(`--doc-line-mult:${cellMult}`)
  if (fmt?.spaceBeforeAuto) styles.push(`margin-top:${cssGridSpacingPt(WORD_AUTO_SPACING_PT)}`)
  else if (fmt?.spaceBefore) styles.push(`margin-top:${cssGridSpacingPt(fmt.spaceBefore / 20)}`)
  if (fmt?.spaceAfterAuto) styles.push(`margin-bottom:${cssGridSpacingPt(WORD_AUTO_SPACING_PT)}`)
  else if (fmt?.spaceAfter) styles.push(`margin-bottom:${cssGridSpacingPt(fmt.spaceAfter / 20)}`)
  // Word sizes an empty line by the paragraph mark / empty run (same as blockAttrs)
  if (markSized && !pictureOnly && fmt?.emptyRunSizeHalfPoints) {
    styles.push(`font-size:${fmt.emptyRunSizeHalfPoints / 2}pt`)
  }
  // Western mark faces only (same scoping as blockAttrs): empty cells keep
  // the Latin-factor rule instead of growing to a CJK mark face
  if (
    markSized &&
    !pictureOnly &&
    fmt?.emptyRunFontFamily &&
    !isCjkFontName(fmt.emptyRunFontFamily)
  ) {
    const fam = fmt.emptyRunFontFamily
    styles.push(`--doc-line-factor:${lineHeightFactor(fam)}`, `font-family:${cssFontFamily(fam)}`)
  }
  const attrs: Record<string, string> = { style: styles.join(';') }
  const classes: string[] = []
  // empty paragraphs get the Latin factor (.doc-table .doc-p-empty) and a <br> line box
  if (pictureOnly) classes.push('doc-p-picture')
  else if (markSized) classes.push('doc-p-empty')
  // the sp-auto-* cell rules (styles.css) zero the auto margins at the cell boundaries
  if (fmt?.spaceBeforeAuto) classes.push('sp-auto-b')
  if (fmt?.spaceAfterAuto) classes.push('sp-auto-a')
  if (classes.length) attrs.class = classes.join(' ')
  // as the editable cell's paragraph carries it (paragraph-marks.ts, SdtExtension)
  if (fmt?.control) attrs['data-sdt'] = 'true'
  if (content.length === 0) return ['div', attrs, ['br', {}]]
  // runs without w:rtl order LTR inside an RTL paragraph (same rule as the editor's paraContentSpec)
  const ltrRuns =
    (fmt?.bidi || inferredBidi(fmt, runs ?? undefined)) && !!runs?.length && !runs.some((r) => r.cs)
  return ltrRuns
    ? ['div', attrs, ['span', { class: 'doc-ltr-runs' }, ...content]]
    : ['div', attrs, ...content]
}

/** anchored shapes/textboxes of a table cell: a zero-width float strut whose
 * height reserves the lowest box bottom (Word grows the row to hold them);
 * wrapNone boxes overlay the cell without growing it */
export function cellBoxesSpec(boxes: TextboxDisplay[]): DomSpec {
  if (boxes.length === 0) return ['div', { class: 'doc-cell-boxes' }]
  let bottom = 0
  for (const b of boxes) {
    if (b.noWrap) continue
    bottom = Math.max(bottom, (b.offsetYEmu ?? 0) / 9525 + (b.heightPx ?? b.minHeightPx ?? 0))
  }
  return [
    'div',
    {
      class: 'doc-cell-boxes',
      contenteditable: 'false',
      style: bottom > 0 ? `height:${bottom.toFixed(1)}px` : '',
    },
    ...boxes.map((b): DomSpec => {
      const spec = renderTextboxSpec(b, { inCell: true })
      if (b.floating) return spec
      const left = (b.offsetXEmu ?? 0) / 9525
      const top = (b.offsetYEmu ?? 0) / 9525
      return [
        'div',
        { style: `position:absolute;left:${left.toFixed(1)}px;top:${top.toFixed(1)}px` },
        spec,
      ]
    }),
  ]
}

/** read-only <table> DOM spec from the display model (vMerge -> rowSpan);
 *  nested = rendered inside a cell, capped at the cell instead of spilling into page margins */
export function renderTableSpec(model: TableModel, nested = false): DomSpec {
  // grid positions per row (accounting for colSpan) so vertical merges line up
  const positions: number[][] = model.rows.map((row) => {
    let col = 0
    return row.map((cell) => {
      const at = col
      col += cell.colSpan ?? 1
      return at
    })
  })

  const bodyRows: DomSpec[] = model.rows.map((row, ri) => {
    const tds: DomSpec[] = []
    row.forEach((cell, ci) => {
      if (cell.vMerge === 'continue') return
      let rowSpan = 1
      if (cell.vMerge === 'restart') {
        const gridCol = positions[ri][ci]
        for (let r = ri + 1; r < model.rows.length; r++) {
          const idx = positions[r].indexOf(gridCol)
          if (idx === -1 || model.rows[r][idx].vMerge !== 'continue') break
          rowSpan++
        }
      }
      const collapsedBw = collapsedCellBw(row, ci)
      const style = [
        // gridBefore/gridAfter placeholder: bare grid space, never bordered/filled
        cell.gridGap ? 'border:none;background:none' : '',
        // vertical-text cells: writing-mode rides the .cell-vert/.cell-clip wrapper below
        cell.textDirection ? 'position:relative' : '',
        // authored colors stay the declarations; --dk-* twins feed the dark page (dark-page.ts)
        cell.styleColor ? `color:#${cell.styleColor};${dkColor(cell.styleColor)}` : '',
        cell.styleBold ? 'font-weight:600' : '',
        cell.fill ? `background-color:#${cell.fill};${dkBackground(`#${cell.fill}`)}` : '',
        cell.align ? `text-align:${cell.align}` : '',
        cell.vAlign && cell.vAlign !== 'top'
          ? `vertical-align:${cell.vAlign === 'center' ? 'middle' : 'bottom'}`
          : '',
        // w:tcBorders — nested/read-only tables get no default gridlines, so
        // per-cell borders are the only line source for style-less documents
        ...(['top', 'left', 'bottom', 'right'] as const).map((side) => {
          const v = borderLineCss(cell.borders?.[side])
          const collapsed =
            side === 'left' ? collapsedBw?.l : side === 'right' ? collapsedBw?.r : undefined
          const bw =
            side === 'left' || side === 'right'
              ? (collapsed ?? borderWidthPx(cell.borders?.[side]))
              : undefined
          if (!v) return collapsed !== undefined ? `--cell-bw-${DK_SIDE[side]}:${collapsed}px` : ''
          const css = `border-${side}:${v};${dkBorder(DK_SIDE[side], v)}`
          return side === 'left' || side === 'right'
            ? `${css};--cell-bw-${DK_SIDE[side]}:${bw}px`
            : `${css};${bdDeltaCss(side, cell.borders?.[side])}`
        }),
        ...(['top', 'left', 'bottom', 'right'] as const).map((side) =>
          cell.cellMarTwips?.[side] !== undefined
            ? `--doc-cell-pad-${DK_SIDE[side]}:${cellPadPx(cell.cellMarTwips[side]!)}`
            : '',
        ),
      ]
        .filter(Boolean)
        .join(';')
      const tdAttrs: Record<string, string> = {}
      if (style) tdAttrs.style = style
      {
        const ink = fillInk(cell.fill)
        if (ink) tdAttrs['data-ink'] = ink
      }
      // not in-flow evidence for the .cell-vert switch (same as tableCellHtml)
      if (cell.gridGap) tdAttrs['data-grid-gap'] = '1'
      if (cell.colSpan && cell.colSpan > 1) tdAttrs.colspan = String(cell.colSpan)
      if (rowSpan > 1) tdAttrs.rowspan = String(rowSpan)
      const paraBlocks: DomSpec[] = cell.richParas?.length
        ? cell.richParas.map((p, pi, all) => {
            const runs = p.runs.filter((run) => run.text !== '' || run.image)
            return cellParaSpec(
              runSpansWithPads(runs, p.autoSpace),
              runs.map((r) => r.text).join(''),
              runs,
              p,
              !!cell.hideMark && pi === all.length - 1,
            )
          })
        : cell.paras.map((p, pi, all) =>
            cellParaSpec(
              p === '' ? [] : [...padSegments(p, true, false, {})],
              p,
              null,
              undefined,
              !!cell.hideMark && pi === all.length - 1,
            ),
          )
      // nested tables spliced in at their paragraph anchors (cells with them are never editable)
      const nested = cell.nestedTables ?? []
      const anchorOf = (i: number) =>
        Math.min(cell.nestedTableAnchors?.[i] ?? paraBlocks.length, paraBlocks.length)
      // anchored shapes group before their anchor paragraph (same strut as the
      // editable docCellBoxes node), so read-only and nested cells draw them too
      const boxGroups = new Map<number, TextboxDisplay[]>()
      ;(cell.anchoredBoxes ?? []).forEach((b, i) => {
        const at = Math.min(cell.anchoredBoxAnchors?.[i] ?? 0, paraBlocks.length)
        boxGroups.set(at, [...(boxGroups.get(at) ?? []), b])
      })
      const content: unknown[] = []
      let ni = 0
      const boxesAt = (pi: number) => {
        const group = boxGroups.get(pi)
        if (group) content.push(cellBoxesSpec(group))
      }
      paraBlocks.forEach((blk, pi) => {
        while (ni < nested.length && anchorOf(ni) <= pi)
          content.push(renderTableSpec(nested[ni++], true))
        boxesAt(pi)
        content.push(blk)
      })
      while (ni < nested.length) content.push(renderTableSpec(nested[ni++], true))
      boxesAt(paraBlocks.length)
      if (content.length === 0) content.push('\u00a0')
      const clip = cellClipTwips(model, ri, cell, rowSpan)
      const wm = cellWritingMode(cell.textDirection ?? null)
      if (clip !== null) {
        const clipStyle = cellClipStyle(cell.vAlign ?? null, clip)
        tds.push([
          'td',
          tdAttrs,
          ['div', { class: 'cell-clip', style: wm ? `${clipStyle};${wm}` : clipStyle }, ...content],
        ])
      } else if (wm) {
        // rotated text wraps into the row height the horizontal cells produce
        // instead of stretching the row (same rule as tableCellSpec); rows with
        // no other height source drop the wrapper back into flow via the
        // cell-vert-host :has() switch in styles.css
        tdAttrs.class = tdAttrs.class ? `${tdAttrs.class} cell-vert-host` : 'cell-vert-host'
        const av = cellVAlignGridCss(cell.vAlign ?? null)
        tds.push([
          'td',
          tdAttrs,
          ['div', { class: 'cell-vert', style: av ? `${wm};${av}` : wm }, ...content],
        ])
      } else {
        tds.push(['td', tdAttrs, ...content])
      }
    })
    const trAttrs: Record<string, string> = {}
    const rh = model.rowHeightsTwips?.[ri]
    if (rh) {
      const inFlow = row.filter((cell) => !cell.gridGap)
      trAttrs.style = rowHeightCss(
        rh,
        inFlow.map((cell) => cell.borders),
        inFlow.map((cell) => cell.cellMarTwips),
        model.rowHeightRules?.[ri] ?? null,
      )
    }
    return ['tr', trAttrs, ...tds]
  })

  const tableChildren: unknown[] = []
  const spacingShares = model.cellSpacingTwips
    ? cellSpacingGridSharesTwips(model.colWidthsTwips?.length ?? 1, model.cellSpacingTwips)
    : null
  const colPx = !model.widthPct
    ? model.colWidthsTwips?.map((w, i) =>
        Math.max(1, Math.round((w - (spacingShares?.[i] ?? 0)) / 15)),
      )
    : undefined
  if (colPx) {
    tableChildren.push(['colgroup', {}, ...colPx.map((w) => ['col', { style: `width:${w}px` }])])
  } else if (model.colWidthsPct) {
    tableChildren.push([
      'colgroup',
      {},
      ...model.colWidthsPct.map((w) => ['col', { style: `width:${w.toFixed(2)}%` }]),
    ])
  }
  tableChildren.push(['tbody', {}, ...bodyRows])
  const tableAttrs: Record<string, string> = { class: 'doc-table' }
  if (model.bidiVisual) tableAttrs.dir = 'rtl'
  const tableStyles: string[] = []
  let centerMargin: string | null = null
  // --doc-content-w: per-block section content width (differing-width sections); defaults to the page content box
  const contentW = 'var(--doc-content-w,100%)'
  // start-aligned bidiVisual table: hangs from the right margin (see DocTable.renderHTML)
  const rtlStart =
    model.bidiVisual === true && !nested && model.align !== 'center' && model.align !== 'right'
  const spillMargin = rtlStart ? 'var(--doc-margin-left,0px)' : 'var(--doc-margin-right,0px)'
  let widthExpr: string | null = null
  if (model.widthPct) {
    // 'pct' table widths are a share of the section's TEXT COLUMN (see
    // DocTable.renderHTML): differing-margin/width sections resolve through the
    // per-block --doc-content-w; nested tables stay relative to their cell
    widthExpr = nested
      ? `${model.widthPct}%`
      : `calc(${contentW} * ${Number(model.widthPct) / 100})`
    tableStyles.push(`width:${widthExpr}`)
  } else if (colPx) {
    // nested tables are capped by their cell; top-level ones spill into the page
    // margins like Word (centered: both sides via negative-margin centering,
    // left-aligned: right up to the paper edge — see DocTable.renderHTML);
    // indent shifts the table right, so it comes out of the budget
    const widthPx =
      colPx.reduce((sum, w) => sum + w, 0) +
      (model.cellSpacingTwips
        ? Math.round(((colPx.length + 1) * 2 * model.cellSpacingTwips) / 15)
        : outerBorderPx(model.borders ?? null, modelEdgeBorders(model)))
    // w:tblLayout fixed holds the declared widths even past the paper edge (see DocTable.renderHTML)
    if (!nested && model.fixedLayout) {
      widthExpr = `${widthPx}px`
      tableStyles.push(`width:${widthExpr}`, 'max-width:none')
      if (model.align === 'center')
        centerMargin = `margin-left:calc((${contentW} - ${widthPx}px)/2)`
    } else if (!nested && model.align === 'center') {
      const paper = `calc(${contentW} + var(--doc-margin-left,var(--doc-margin-right,0px)) + var(--doc-margin-right,0px))`
      tableStyles.push(`width:min(${widthPx}px,${paper})`)
      centerMargin = `margin-left:calc((${contentW} - min(${widthPx}px,${paper}))/2)`
    } else {
      const indented =
        model.align !== 'center' && model.align !== 'right' && (model.indentTwips ?? 0) !== 0
      const indentPx = indented ? model.indentTwips! / 15 : 0
      const base = nested ? '100%' : `calc(${contentW} + ${spillMargin})`
      // a negative w:tblInd moves the box into the left margin and widens the
      // right-hand spill allowance by the same amount (see DocTable.renderHTML)
      const shift = indentPx < 0 ? `+ ${(-indentPx).toFixed(1)}px` : `- ${indentPx.toFixed(1)}px`
      const avail = indentPx
        ? nested
          ? indentPx > 0
            ? `calc(100% - ${indentPx.toFixed(1)}px)`
            : base
          : `calc(${contentW} + ${spillMargin} ${shift})`
        : base
      widthExpr = `min(${widthPx}px,${avail})`
      tableStyles.push(`width:${widthExpr}`)
    }
  }
  tableStyles.push(...cellPadCss(model.cellMarTwips ?? null))
  // w:tblCellSpacing: the CSS gap is twice the per-cell-side value (see DocTable.renderHTML)
  if (model.cellSpacingTwips) {
    const gapPx = ((model.cellSpacingTwips * 2) / 15).toFixed(1)
    tableStyles.push(
      'border-collapse:separate',
      `border-spacing:${gapPx}px`,
      '--doc-bw-share:0',
      '--doc-bd-share:1',
    )
  }
  if (model.fill) tableStyles.push(`background-color:#${model.fill}`)
  tableStyles.push(...tableBordersCss((model.borders as TableBordersAttr | undefined) ?? null))
  tableStyles.push(
    ...tableRowEatCss(
      (model.borders as TableBordersAttr | undefined) ?? null,
      Boolean(model.cellSpacingTwips),
    ),
  )
  if (model.align === 'center') {
    if (centerMargin) tableStyles.push(centerMargin)
    else tableStyles.push('margin-left:auto', 'margin-right:auto')
  } else if (model.align === 'right') tableStyles.push('margin-left:auto')
  else if (rtlStart)
    tableStyles.push(...rtlStartMarginCss(widthExpr, (model.indentTwips ?? 0) / 15))
  else if (model.indentTwips)
    tableStyles.push(`margin-left:${(model.indentTwips / 15).toFixed(1)}px`)
  if (tableStyles.length > 0) tableAttrs.style = tableStyles.join(';')
  return ['table', tableAttrs, ...tableChildren]
}
