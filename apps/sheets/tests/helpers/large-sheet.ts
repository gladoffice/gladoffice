// SPDX-License-Identifier: Apache-2.0
// Builds fixtures/sheets' 28-large-50k-rows.xlsx at test time (fixtures/sheets/README.md):
// one sheet "Transactions", a styled header and 50 000 rows × 10 columns of integers,
// dates, times, inline strings, decimals, a cached =G*H formula and booleans, with a
// frozen header row and an autofilter over the whole range. Same bytes on every run.
import JSZip from 'jszip'

export const LARGE_SHEET_NAME = '28-large-50k-rows.xlsx'
const ROWS = 50_000
const NS = 'http://schemas.openxmlformats.org'
const REL = `${NS}/officeDocument/2006/relationships`
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

const REGIONS = ['North', 'South', 'East', 'West']
const PRICES: Record<string, number> = {
  Laptop: 1199,
  Monitor: 289,
  Keyboard: 79,
  Headset: 129,
  Dock: 219,
}
const PRODUCTS = Object.keys(PRICES)
const HEADER = [
  'ID',
  'Date',
  'Time',
  'Region',
  'Store',
  'Product',
  'Qty',
  'Unit price',
  'Amount',
  'Returned',
]

// mulberry32: a small seeded generator, so every run writes the same rows
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const str = (ref: string, text: string, style = '') =>
  `<c r="${ref}"${style} t="inlineStr"><is><t>${text}</t></is></c>`

function worksheet(): string {
  const next = random(28)
  const pick = (n: number) => Math.floor(next() * n)
  const rows = [
    `<row r="1">${HEADER.map((h, c) => str(`${'ABCDEFGHIJ'[c]}1`, h, ' s="1"')).join('')}</row>`,
  ]
  for (let i = 1; i <= ROWS; i++) {
    const r = i + 1
    const product = PRODUCTS[pick(5)]!
    const qty = 1 + pick(20)
    const price = PRICES[product]!
    const time = ((8 + pick(12)) * 60 + pick(60)) / 1440
    const store = `Store ${String(1 + pick(40)).padStart(2, '0')}`
    rows.push(
      `<row r="${r}"><c r="A${r}"><v>${100_000 + i}</v></c>` +
        `<c r="B${r}" s="2"><v>${45658 + Math.floor((i * 365) / ROWS)}</v></c>` +
        `<c r="C${r}" s="3"><v>${time}</v></c>` +
        str(`D${r}`, REGIONS[pick(4)]!) +
        str(`E${r}`, store) +
        str(`F${r}`, product) +
        `<c r="G${r}"><v>${qty}</v></c><c r="H${r}" s="4"><v>${price}</v></c>` +
        `<c r="I${r}" s="4"><f>G${r}*H${r}</f><v>${qty * price}</v></c>` +
        `<c r="J${r}" t="b"><v>${next() < 0.03 ? 1 : 0}</v></c></row>`,
    )
  }
  const last = ROWS + 1
  return (
    `${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${REL}">` +
    `<dimension ref="A1:J${last}"/><sheetViews><sheetView tabSelected="1" workbookViewId="0">` +
    '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
    '<selection pane="bottomLeft"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>' +
    '<cols><col min="1" max="1" width="10.7109375" customWidth="1"/>' +
    '<col min="2" max="3" width="11.7109375" customWidth="1"/>' +
    '<col min="4" max="6" width="12.7109375" customWidth="1"/>' +
    '<col min="7" max="10" width="11.7109375" customWidth="1"/></cols>' +
    `<sheetData>${rows.join('')}</sheetData><autoFilter ref="A1:J${last}"/>` +
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>'
  )
}

const contentTypes =
  `${HEAD}<Types xmlns="${NS}/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'

const rels = (items: [string, string][]) =>
  `${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">` +
  items
    .map(
      ([type, target], i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`,
    )
    .join('') +
  '</Relationships>'

const workbook =
  `${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${REL}">` +
  '<sheets><sheet name="Transactions" sheetId="1" r:id="rId1"/></sheets>' +
  '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">' +
  `Transactions!$A$1:$J$${ROWS + 1}</definedName></definedNames>` +
  '<calcPr calcId="124519" fullCalcOnLoad="1"/></workbook>'

const font = (bold: string) =>
  `<font>${bold}<sz val="11"/><name val="Calibri"/><family val="2"/></font>`
const xf = (numFmt: number, extra = '') =>
  `<xf numFmtId="${numFmt}" fontId="0" fillId="0" borderId="0" xfId="0"${extra}/>`
const styles =
  `${HEAD}<styleSheet xmlns="${NS}/spreadsheetml/2006/main">` +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/>' +
  '<numFmt numFmtId="165" formatCode="hh:mm"/><numFmt numFmtId="166" formatCode="#,##0.00"/></numFmts>' +
  `<fonts count="2">${font('')}${font('<b/>')}</fonts>` +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  `<cellXfs count="5">${xf(0)}` +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  `${xf(164, ' applyNumberFormat="1"')}${xf(165, ' applyNumberFormat="1"')}${xf(166, ' applyNumberFormat="1"')}</cellXfs>` +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'

export async function buildLargeSheet(): Promise<Uint8Array> {
  const zip = new JSZip()
  const date = new Date(Date.UTC(2026, 10, 3, 9))
  const add = (name: string, data: string) => zip.file(name, data, { date, createFolders: false })
  add('[Content_Types].xml', contentTypes)
  add('_rels/.rels', rels([['officeDocument', 'xl/workbook.xml']]))
  add('xl/workbook.xml', workbook)
  add(
    'xl/_rels/workbook.xml.rels',
    rels([
      ['worksheet', 'worksheets/sheet1.xml'],
      ['styles', 'styles.xml'],
    ]),
  )
  add('xl/styles.xml', styles)
  add('xl/worksheets/sheet1.xml', worksheet())
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
