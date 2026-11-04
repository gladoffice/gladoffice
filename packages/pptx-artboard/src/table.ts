// SPDX-License-Identifier: Apache-2.0
// Tables as PowerPoint tables (docs/spec/editors.md, Tables): the artboard table written
// as an <a:tbl> graphic frame with its own fills and per-side borders, and read back.
import {
  cellBoxes,
  cellText,
  createTable,
  setCellText,
  type CellBorder,
  type Fill,
  type TableCell,
  type PptxTableCellSource,
  type TableElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { escapeXmlAttr, generateParagraphXml, type Paragraph } from '@gladoffice/pptx-engine'
import { emu, hexColor } from './units'
import { TABLE_FLAGS, tableProvenance, cellProvenance, tableStyleId } from './table-styles'

/** PowerPoint's built-in "No Style, No Grid": the cells' own fills and lines are all there is */
const NO_STYLE = '{2D5ABB26-0587-4C30-8999-92F81FD0307C}'

const solid = (css: Fill): string => {
  if (typeof css !== 'string') {
    const stops = css.stops
      .map(
        (s) =>
          `<a:gs pos="${Math.round(s.offset * 100000)}">${solid(s.color).replace(/<\/?a:solidFill>/g, '')}</a:gs>`,
      )
      .join('')
    return `<a:gradFill><a:gsLst>${stops}</a:gsLst>${css.type === 'radial' ? '<a:path path="circle"/>' : `<a:lin ang="${Math.round(((css.angle + 270) % 360) * 60000)}" scaled="0"/>`}</a:gradFill>`
  }
  const hex = hexColor(css)
  if (!hex) return '<a:noFill/>'
  const alpha = hex.length === 9 ? Math.round((parseInt(hex.slice(7), 16) / 255) * 100000) : 100000
  return `<a:solidFill><a:srgbClr val="${hex.slice(1, 7)}">${alpha < 100000 ? `<a:alpha val="${alpha}"/>` : ''}</a:srgbClr></a:solidFill>`
}

function line(tag: string, b: CellBorder | undefined): string {
  if (!b || b.width <= 0) return `<a:${tag} w="0"><a:noFill/></a:${tag}>`
  return `<a:${tag} w="${emu(b.width)}" cap="flat" cmpd="sng" algn="ctr">${solid(b.color)}<a:prstDash val="${escapeXmlAttr(b.strokeDash?.preset ?? 'solid')}"/></a:${tag}>`
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const
const ANCHOR = { top: 't', middle: 'ctr', bottom: 'b' } as const

/**
 * The table's graphic frame. `paragraphs` turns a cell's text box into engine paragraphs
 * (the export's own writer, so cells and text boxes write runs the same way).
 */
export function tableXml(
  t: TableElement,
  id: number,
  paragraphs: (text: TextElement) => Paragraph[],
  prepareLinks?: (paragraphs: Paragraph[]) => void,
): string {
  const fallback: CellBorder = { color: t.borderColor, width: t.borderWidth }
  const provenance = tableProvenance(t)
  const boxes = new Map(cellBoxes(t).map((b) => [`${b.row}:${b.col}`, b]))
  const inset = emu(t.padding)
  const rows = t.rows
    .map((r, row) => {
      const cells = r.cells
        .map((cell, col) => {
          const box = boxes.get(`${row}:${col}`)
          // a covered cell: horizontal and/or vertical continuation of the merge above/left
          if (!box) {
            const above = row > 0 && covers(t, row - 1, col, row, col)
            const left = col > 0 && covers(t, row, col - 1, row, col)
            const attrs = `${left ? ' hMerge="1"' : ''}${above ? ' vMerge="1"' : ''}`
            return `<a:tc${attrs}><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody><a:tcPr/></a:tc>`
          }
          const span = `${(cell.colSpan ?? 1) > 1 ? ` gridSpan="${cell.colSpan}"` : ''}${(cell.rowSpan ?? 1) > 1 ? ` rowSpan="${cell.rowSpan}"` : ''}`
          const text = cellText(t, box)
          const source = cellProvenance(provenance?.cells[row]?.[col])
          const body = tableTextXml(text, source, paragraphs, prepareLinks)
          const sides = cell.borders ?? {}
          const border = (side: (typeof SIDES)[number], tag: string) => {
            const current = sides[side] ?? fallback
            return source && sameBorder(current, source.borders[side])
              ? (source.borderXml[side] ?? '')
              : line(tag, current)
          }
          const cellFill =
            source && JSON.stringify(box.fill ?? '') === JSON.stringify(source.fill ?? '')
              ? (source.fillXml ?? '')
              : box.fill
                ? solid(box.fill)
                : '<a:noFill/>'
          const tcPr =
            `<a:tcPr marL="${inset}" marR="${inset}" marT="${inset}" marB="${inset}" anchor="${ANCHOR[cell.verticalAlign ?? 'top']}">` +
            border('left', 'lnL') +
            border('right', 'lnR') +
            border('top', 'lnT') +
            border('bottom', 'lnB') +
            (sides.tlToBr ? line('lnTlToBr', sides.tlToBr) : '') +
            cellFill +
            '</a:tcPr>'
          return `<a:tc${span}>${body}${tcPr}</a:tc>`
        })
        .join('')
      return `<a:tr h="${emu(r.height)}">${cells}</a:tr>`
    })
    .join('')
  const flags = TABLE_FLAGS.filter((key) => typeof t[key] === 'boolean')
    .map((key) => ` ${key}="${t[key] ? 1 : 0}"`)
    .join('')
  const style = tableStyleId(t.styleId) ?? (t.pptxStyle ? undefined : NO_STYLE)
  const grid = t.columns.map((w) => `<a:gridCol w="${emu(w)}"/>`).join('')
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${escapeXmlAttr(t.name ?? `Table ${id}`)}"/>` +
    '<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>' +
    `<p:xfrm${t.rotation ? ` rot="${Math.round(t.rotation * 60000)}"` : ''}><a:off x="${emu(t.x)}" y="${emu(t.y)}"/><a:ext cx="${emu(t.width)}" cy="${emu(t.height)}"/></p:xfrm>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">' +
    `<a:tbl><a:tblPr${t.rtl ? ' rtl="1"' : ''}${flags}>${style ? `<a:tableStyleId>${escapeXmlAttr(style)}</a:tableStyleId>` : ''}</a:tblPr><a:tblGrid>${grid}</a:tblGrid>${rows}</a:tbl>` +
    '</a:graphicData></a:graphic></p:graphicFrame>'
  )
}

const sameBorder = (a: CellBorder | undefined, b: CellBorder | undefined) =>
  (a?.width ?? 0) === (b?.width ?? 0) &&
  JSON.stringify(a?.strokeDash) === JSON.stringify(b?.strokeDash) &&
  (!a?.width || a.color.toLowerCase() === b?.color.toLowerCase())

/** Keep untouched text XML, and preserve inherited run defaults through ordinary edits. */
function tableTextXml(
  text: TextElement,
  source: PptxTableCellSource | undefined,
  paragraphs: (text: TextElement) => Paragraph[],
  prepareLinks?: (paragraphs: Paragraph[]) => void,
): string {
  const current = paragraphs(text)
  const baseline = source ? paragraphs({ ...text, ...source.text }) : undefined
  if (
    source?.textXml &&
    !/<a:hlink(?:Click|MouseOver)\b/.test(source.textXml) &&
    JSON.stringify(current) === JSON.stringify(baseline)
  )
    return source.textXml
  const oldText = source?.text.text ?? ''
  const newText = text.text
  let prefix = 0
  while (prefix < oldText.length && prefix < newText.length && oldText[prefix] === newText[prefix])
    prefix++
  let suffix = 0
  while (
    suffix < oldText.length - prefix &&
    suffix < newText.length - prefix &&
    oldText.at(-suffix - 1) === newText.at(-suffix - 1)
  )
    suffix++
  const oldPosition = (at: number) =>
    at < prefix
      ? at
      : at >= newText.length - suffix
        ? oldText.length - newText.length + at
        : Math.max(0, prefix - 1)
  const newPosition = (at: number) =>
    at <= prefix
      ? at
      : at >= oldText.length - suffix
        ? newText.length - oldText.length + at
        : prefix
  const boundaries = source?.runs.flatMap((r) => [newPosition(r.start), newPosition(r.end)]) ?? []
  const oldRuns: Array<{ start: number; end: number; run: Paragraph['runs'][number] }> = []
  let beforeAt = 0
  for (const p of baseline ?? []) {
    for (const run of p.runs) {
      oldRuns.push({ start: beforeAt, end: beforeAt + run.text.length, run })
      beforeAt += run.text.length
    }
    beforeAt++
  }
  let start = 0
  for (const p of current) {
    p.runs = p.runs.flatMap((run) => {
      const end = start + run.text.length
      const cuts = [
        ...new Set([start, ...boundaries.filter((b) => b > start && b < end), end]),
      ].sort((a, b) => a - b)
      const runs = cuts.slice(0, -1).map((at, i) => {
        const segment = { ...run, text: run.text.slice(at - start, cuts[i + 1]! - start) }
        const oldAt = oldPosition(at)
        const previous = oldRuns.find(
          (r) => r.start <= oldAt && (oldAt < r.end || (r.start === r.end && oldAt === r.start)),
        )?.run
        const origin = source?.runs.find(
          (r) => r.start <= oldAt && (oldAt < r.end || (r.start === r.end && oldAt === r.start)),
        )
        for (const key of origin?.inherited ?? []) {
          if (previous && segment[key] === previous[key]) {
            if (key === 'color') {
              delete segment.color
              segment.colorInherited = true
            } else if (key === 'bold') {
              delete segment.bold
              segment.boldImplicit = true
            } else if (key === 'italic') {
              delete segment.italic
              segment.italicImplicit = true
            } else {
              delete segment.fontFamily
              segment.fontImplicit = true
            }
          }
        }
        return segment
      })
      start = end
      return runs.length ? runs : [run]
    })
    p.runs = p.runs.reduce<Paragraph['runs']>((merged, run) => {
      const previous = merged.at(-1)
      const style = (r: Paragraph['runs'][number]) => JSON.stringify({ ...r, text: undefined })
      if (previous && style(previous) === style(run)) previous.text += run.text
      else merged.push(run)
      return merged
    }, [])
    start++
  }
  prepareLinks?.(current)
  const body = current.map(generateParagraphXml).join('') || '<a:p/>'
  return `<a:txBody><a:bodyPr/><a:lstStyle/>${body}</a:txBody>`
}

/** does the cell at (r, c) span over (row, col)? */
function covers(t: TableElement, r: number, c: number, row: number, col: number): boolean {
  for (let rr = r; rr >= 0; rr--)
    for (let cc = c; cc >= 0; cc--) {
      const cell = t.rows[rr]?.cells[cc]
      if (cell && !cell.merged)
        return rr + (cell.rowSpan ?? 1) > row && cc + (cell.colSpan ?? 1) > col
    }
  return false
}

/** One imported cell: its text box (box-local, insets applied), fill, lines and spans. */
export interface ImportedCell {
  row: number
  col: number
  colSpan: number
  rowSpan: number
  text: TextElement | null
  verticalAlign: 'top' | 'middle' | 'bottom'
  fill?: Fill
  borders: NonNullable<TableCell['borders']>
  padding: number
}

/**
 * The artboard table for an imported grid: the most common text look becomes the table's
 * style, each cell keeps what differs from it, and every rendered border is the cell's own.
 */
export function tableFrom(
  box: { x: number; y: number; w: number; h: number },
  columns: number[],
  rowHeights: number[],
  cells: ImportedCell[],
): TableElement {
  const t = createTable({
    rows: rowHeights.length,
    cols: columns.length,
    x: box.x,
    y: box.y,
    width: box.w,
    height: box.h,
  })
  t.columns = [...columns]
  t.rows.forEach((r, i) => (r.height = rowHeights[i]!))
  const texts = cells.flatMap((c) => (c.text ? [c.text] : []))
  const common = <K extends keyof TextElement>(k: K, fallback: TextElement[K]): TextElement[K] => {
    const counts = new Map<TextElement[K], number>()
    for (const text of texts) counts.set(text[k], (counts.get(text[k]) ?? 0) + text.text.length + 1)
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
  }
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'color', 'align', 'lineHeight'] as const)
    (t as unknown as Record<string, unknown>)[k] = common(k, t[k] as never)
  for (const k of ['italic', 'underline', 'strike', 'letterSpacing'] as const)
    (t as unknown as Record<string, unknown>)[k] = common(k, t[k] as never)
  const paddings = cells.map((c) => c.padding).sort((a, b) => a - b)
  t.padding = paddings[Math.floor(paddings.length / 2)] ?? t.padding
  // the most common line becomes the table's border; sides that differ stay on the cell
  const key = (b: CellBorder | undefined) => (b && b.width > 0 ? `${b.color} ${b.width}` : 'none')
  const lines = new Map<string, number>()
  for (const c of cells)
    for (const side of SIDES)
      lines.set(key(c.borders[side]), (lines.get(key(c.borders[side])) ?? 0) + 1)
  const usual = [...lines].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'none'
  if (usual === 'none') t.borderWidth = 0
  else {
    const [color, width] = usual.split(' ')
    t.borderColor = color!
    t.borderWidth = Number(width)
  }
  for (const c of cells) {
    const cell = t.rows[c.row]?.cells[c.col]
    if (!cell) continue
    // spans end at the grid's edge (a crafted file can claim billions)
    const colSpan = Math.max(1, Math.min(c.colSpan, columns.length - c.col))
    const rowSpan = Math.max(1, Math.min(c.rowSpan, rowHeights.length - c.row))
    if (colSpan > 1) cell.colSpan = colSpan
    if (rowSpan > 1) cell.rowSpan = rowSpan
    for (let r = c.row; r < c.row + rowSpan; r++)
      for (let k = c.col; k < c.col + colSpan; k++)
        if ((r !== c.row || k !== c.col) && t.rows[r]?.cells[k])
          t.rows[r]!.cells[k] = { text: '', merged: true }
    if (c.text) setCellText(t, c.row, c.col, c.text)
    if (c.fill) cell.fill = c.fill
    if (c.verticalAlign !== 'top') cell.verticalAlign = c.verticalAlign
    const own: NonNullable<TableCell['borders']> = {}
    for (const side of SIDES)
      if (c.borders[side]?.strokeDash || key(c.borders[side]) !== usual)
        own[side] = c.borders[side] ?? { color: t.borderColor, width: 0 }
    if (c.borders.tlToBr) own.tlToBr = c.borders.tlToBr
    if (Object.keys(own).length) cell.borders = own
  }
  return t
}
