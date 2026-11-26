// SPDX-License-Identifier: Apache-2.0
// Small workbooks written as xlsx XML directly (no engine), and the order book the edit and
// merge tests change: a header, item rows with a row formula, a total, and a summary sheet.
import { strToU8, zipSync } from 'fflate'
import { colNumber } from '../src/a1'

export type Value = string | number | { v: string | number; s: number }
interface Book {
  sheets: { name: string; cells: Record<string, Value> }[]
  names?: { name: string; ref: string }[]
  merges?: Record<string, string[]>
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const NS =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

function cellXml(a: string, value: Value): string {
  const { v, s } = typeof value === 'object' ? value : { v: value, s: 0 }
  const st = s ? ` s="${s}"` : ''
  if (typeof v === 'number') return `<c r="${a}"${st}><v>${v}</v></c>`
  if (v.startsWith('=')) return `<c r="${a}"${st}><f>${esc(v.slice(1))}</f></c>`
  return `<c r="${a}"${st} t="inlineStr"><is><t>${esc(v)}</t></is></c>`
}

function sheetXml(cells: Record<string, Value>, merges: string[] = []): string {
  const rows = new Map<number, [number, string][]>()
  for (const [a, v] of Object.entries(cells)) {
    const m = /^([A-Z]+)(\d+)$/.exec(a)!
    const r = Number(m[2])
    rows.set(r, [...(rows.get(r) ?? []), [colNumber(m[1]!), cellXml(a, v)]])
  }
  const data = [...rows.keys()]
    .sort((a, b) => a - b)
    .map(
      (r) =>
        `<row r="${r}">${rows
          .get(r)!
          .sort((a, b) => a[0] - b[0])
          .map((c) => c[1])
          .join('')}</row>`,
    )
    .join('')
  const mc = merges.length
    ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
    : ''
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${NS}><sheetData>${data}</sheetData>${mc}</worksheet>`
}

/** an xlsx of the book */
export function xlsxOf(book: Book): Uint8Array {
  const files: Record<string, Uint8Array> = {}
  const put = (n: string, s: string) => (files[n] = strToU8(s))
  const n = book.sheets.length
  put(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${book.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
  )
  put(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  const names = book.names?.length
    ? `<definedNames>${book.names.map((d) => `<definedName name="${d.name}">${esc(d.ref)}</definedName>`).join('')}</definedNames>`
    : ''
  put(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${NS}><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${names}<calcPr calcId="191029"/></workbook>`,
  )
  put(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${book.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  )
  put(
    'xl/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  )
  book.sheets.forEach((s, i) =>
    put(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.cells, book.merges?.[s.name])),
  )
  return zipSync(files, { mtime: new Date(1980, 0, 1) })
}

export interface OrdersOptions {
  rows?: number
  /** rows inserted before these item numbers (1-based item index), as Excel does */
  insertAt?: number[]
  /** item index -> new quantity */
  quantities?: Record<number, number>
  /** extra cells on the Summary sheet */
  summary?: Record<string, Value>
  names?: { name: string; ref: string }[]
  /** a sheet added at a position (0: before Orders) */
  added?: { at: number; name: string; cells: Record<string, Value> }
}

/**
 * Orders: A1 a title, row 2 a header, item rows from row 3 (`=B*C` in D), a total below them
 * (`=SUM(D3:Dlast)`); Summary: the total of the orders. Inserted rows are blank rows that move
 * the rows below them, with every reference rewritten as Excel would.
 */
export function orders(o: OrdersOptions = {}): Book {
  const n = o.rows ?? 30
  const ins = new Set(o.insertAt ?? [])
  const cells: Record<string, Value> = {
    A1: { v: 'Order book', s: 1 },
    A2: 'Item',
    B2: 'Qty',
    C2: 'Price',
    D2: 'Amount',
  }
  let r = 3
  for (let i = 1; i <= n; i++) {
    if (ins.has(i)) r++
    cells[`A${r}`] = `Item ${i}`
    cells[`B${r}`] = o.quantities?.[i] ?? i
    cells[`C${r}`] = { v: 2.5, s: 2 }
    cells[`D${r}`] = { v: `=B${r}*C${r}`, s: 2 }
    r++
  }
  const last = r - 1
  cells[`C${r + 1}`] = 'Total'
  // a row inserted before the first item moves the start of the range, as Excel rewrites it
  cells[`D${r + 1}`] = { v: `=SUM(D${ins.has(1) ? 4 : 3}:D${last})`, s: 2 }
  const sheets: Book['sheets'] = [
    { name: 'Orders', cells },
    {
      name: 'Summary',
      cells: {
        A1: 'Total',
        B1: `=Orders!D${r + 1}`,
        A2: 'Prepared by',
        A3: 'Checked by',
        ...(o.summary ?? {}),
      },
    },
  ]
  if (o.added) sheets.splice(o.added.at, 0, { name: o.added.name, cells: o.added.cells })
  return {
    sheets,
    merges: { Orders: ['A1:D1'] },
    ...(o.names ? { names: o.names } : {}),
  }
}
