// SPDX-License-Identifier: Apache-2.0
// Paste a table (docs/spec/conversions.md, Slides and Design): HTML with a `<table>` or
// tab-separated text becomes a grid of cell text. Clipboard HTML is untrusted: it is parsed
// into an inert document (no scripts run, nothing loads) and only the cells' text and
// spans are read; no markup reaches the document.
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { TableCell, TableElement } from '../types'
import { createTable } from '../utils/table'
import { designScaleOf } from '../utils/pages'

/** the largest grid a paste makes; the rest is left out */
const MAX_ROWS = 500
const MAX_COLS = 100

/**
 * Tab-separated text as Excel, Google Sheets and Calc copy it: cells split by tabs, rows by
 * line breaks; a cell in double quotes may hold tabs, line breaks and doubled quotes. A
 * table has at least two rows and two columns and every row as many cells; otherwise null.
 */
export function parseTsv(text: string): string[][] | null {
  const src = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  if (!src.includes('\t')) return null
  const rows: string[][] = []
  let row: string[] = []
  let i = 0
  for (;;) {
    let cell: string | null = null
    if (src[i] === '"') {
      let j = i + 1
      let value = ''
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            value += '"'
            j += 2
            continue
          }
          break
        }
        value += src[j++]
      }
      // a quoted cell ends at its closing quote, right before a tab, a line break or the end
      const end = j + 1
      if (j < src.length && (end === src.length || src[end] === '\t' || src[end] === '\n')) {
        cell = value
        i = end
      }
    }
    if (cell === null) {
      let j = i
      while (j < src.length && src[j] !== '\t' && src[j] !== '\n') j++
      cell = src.slice(i, j)
      i = j
    }
    row.push(cell)
    if (src[i] === '\t') {
      i++
      continue
    }
    rows.push(row)
    row = []
    if (i >= src.length) break
    i++
  }
  const cols = rows[0]!.length
  if (rows.length < 2 || cols < 2 || rows.some((r) => r.length !== cols)) return null
  return rows.slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS))
}

const BLOCK = /^(P|DIV|LI|H[1-6]|BLOCKQUOTE|PRE|UL|OL|DL|DT|DD|TABLE|TR)$/
const SKIP = /^(STYLE|SCRIPT|TEMPLATE|NOSCRIPT|HEAD|TITLE)$/

/** a break that ends its block shows no line of its own (an empty cell is often a lone `<br>`) */
const closed = (block: string) => block.replace(/\n *$/, '')

/** the text of a node: source whitespace collapses, `<br>` and blocks break lines */
function textOf(node: Element, preserve = false): string {
  const whitespace = (node as HTMLElement).style?.whiteSpace
  if (whitespace) preserve = /^(pre|pre-wrap|break-spaces)$/.test(whitespace)
  const blocks: string[] = []
  let out = ''
  for (const n of node.childNodes) {
    if (n.nodeType === 3) {
      const text = n.nodeValue ?? ''
      out += preserve ? text : text.replace(/\s+/g, ' ')
    } else if (n.nodeType === 1) {
      const child = n as Element
      const tag = child.tagName.toUpperCase()
      if (tag === 'BR') out += '\n'
      else if (SKIP.test(tag)) continue
      else if (BLOCK.test(tag)) {
        blocks.push(out, textOf(child, preserve))
        out = ''
      } else out += textOf(child, preserve)
    }
  }
  if (!blocks.length) return out
  return [...blocks, out]
    .filter((block) => /[^ ]/.test(block))
    .map(closed)
    .join('\n')
}

const cellText = (el: Element) =>
  closed(textOf(el))
    .split('\n')
    .map((line) => line.replace(/ +/g, ' ').replace(/^ | $/g, ''))
    .join('\n')

const span = (el: Element, name: string, max: number) => {
  const n = Number.parseInt(el.getAttribute(name) ?? '1', 10)
  // rowspan="0" runs to the end of its row group
  if (n === 0) return max
  return Math.min(max, Math.max(1, Number.isFinite(n) ? n : 1))
}

/**
 * The first `<table>` in clipboard HTML as a full grid: a spanning cell sits on its
 * top-left with `colSpan`/`rowSpan`, the cells it covers are `merged`. Null without one, and
 * with `alone` when there is text outside it.
 */
export function parseHtmlTable(html: string, alone = false): TableCell[][] | null {
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  const table = doc.querySelector('table')
  if (!table) return null
  table.remove()
  if (alone && textOf(doc.body).trim()) return null
  // the table's own rows (head, bodies, foot), not those of tables nested in its cells
  const trs = [...table.querySelectorAll('tr')]
    .filter((tr) => tr.closest('table') === table)
    .slice(0, MAX_ROWS)
  const grid: TableCell[][] = trs.map(() => [])
  let groupEnd = 0
  trs.forEach((tr, r) => {
    while (groupEnd < trs.length && trs[groupEnd]!.parentElement === tr.parentElement) groupEnd++
    let c = 0
    for (const td of tr.children) {
      if (td.tagName !== 'TD' && td.tagName !== 'TH') continue
      while (grid[r]![c]) c++
      if (c >= MAX_COLS) break
      const colSpan = span(td, 'colspan', MAX_COLS - c)
      const rowSpan = span(td, 'rowspan', groupEnd - r)
      for (let dr = 0; dr < rowSpan; dr++)
        for (let dc = 0; dc < colSpan; dc++)
          grid[r + dr]![c + dc] =
            dr || dc
              ? { text: '', merged: true }
              : {
                  text: cellText(td),
                  ...(colSpan > 1 ? { colSpan } : {}),
                  ...(rowSpan > 1 ? { rowSpan } : {}),
                }
      c += colSpan
    }
  })
  const rows = grid.filter((row) => row.length)
  const cols = Math.max(0, ...rows.map((row) => row.length))
  if (!rows.length || !cols) return null
  return rows.map((row) => Array.from({ length: cols }, (_, c) => row[c] ?? { text: '' }))
}

/** The clipboard's table: its HTML table first (one table, not two), else its TSV text. */
export function tableFromClipboard(
  html: string,
  text: string,
  alone = false,
): TableCell[][] | null {
  const fromHtml = /<table[\s>]/i.test(html) ? parseHtmlTable(html, alone) : null
  if (fromHtml) return fromHtml
  return parseTsv(text)?.map((row) => row.map((t) => ({ text: t }))) ?? null
}

/** A table element holding `cells`, sized as Insert › Table sizes a new one. */
export function createPastedTable(
  cells: TableCell[][],
  doc: { width: number; height: number },
): TableElement {
  const k = designScaleOf(doc)
  const rows = cells.length
  const cols = cells[0]!.length
  const width = Math.round(Math.min(240 * k * cols, doc.width * 0.8))
  const height = Math.round(Math.min(64 * k * rows, doc.height * 0.8))
  // the type fits a row: its padding (10 px) above and below, one line at 1.2
  const fontSize = Math.max(8, Math.round(Math.min(24 * k, (height / rows - 20) / 1.2)))
  const table = createTable({ rows, cols, width, height, fontSize })
  table.rows.forEach((row, r) => (row.cells = cells[r]!))
  return table
}
