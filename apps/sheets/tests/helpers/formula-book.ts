// SPDX-License-Identifier: Apache-2.0
// Three sheets with every form a formula has in a file: names, tables, arrays, shared formulas,
// functions behind a marker, sheet spans, and what our engine cannot compute.
import { strToU8, zipSync } from 'fflate'

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const SML = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>'

type FileCell =
  | number
  | string
  | {
      f?: string
      v?: number | string
      ref?: string
      cm?: true
      si?: number
      /** the cell's <is> as XML */
      rich?: string
    }

function sheetXml(cells: Record<string, FileCell>, tail = '') {
  const rows = new Map<number, string>()
  // a row has its cells in order, all in columns of one letter
  for (const [address, given] of Object.entries(cells).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const row = Number(/\d+/.exec(address)![0])
    const cell = typeof given === 'string' ? { rich: '<t>' + given + '</t>' } : given
    let xml: string
    if (typeof cell === 'number') xml = `<c r="${address}"><v>${cell}</v></c>`
    else if (cell.rich) xml = `<c r="${address}" t="inlineStr"><is>${cell.rich}</is></c>`
    else {
      const array = cell.si === undefined && cell.ref ? ` t="array" ref="${cell.ref}"` : ''
      const shared =
        cell.si === undefined
          ? ''
          : ` t="shared"${cell.ref ? ` ref="${cell.ref}"` : ''} si="${cell.si}"`
      const attributes = (typeof cell.v === 'string' ? ' t="str"' : '') + (cell.cm ? ' cm="1"' : '')
      const value = cell.v === undefined ? '' : `<v>${cell.v}</v>`
      xml = `<c r="${address}"${attributes}><f${array}${shared}>${cell.f ?? ''}</f>${value}</c>`
    }
    rows.set(row, (rows.get(row) ?? '') + xml)
  }
  const data = [...rows]
    .sort(([a], [b]) => a - b)
    .map(([r, xml]) => `<row r="${r}">${xml}</row>`)
    .join('')
  return `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${REL}"><sheetData>${data}</sheetData>${tail}</worksheet>`
}

const LEDGER: Record<string, FileCell> = {
  A1: 'Item',
  B1: 'Amount',
  C1: 'Tax',
  D1: { rich: '<r><rPr><b/></rPr><t>Bold</t></r><r><t> and plain</t></r>' },
  A2: 'c',
  B2: 400,
  C2: { f: 'B2*TaxRate', v: 100 },
  A3: 'a',
  B3: 100,
  C3: { f: 'B3*TaxRate', v: 25 },
  A4: 'd',
  B4: 300,
  C4: { f: 'B4*TaxRate', v: 75 },
  A5: 'b',
  B5: 200,
  C5: { f: 'B5*TaxRate', v: 50 },
  C7: { f: 'SUM(C2:C5)', v: 250 },
  D2: { f: 'B2*2+$B$2', v: 1200, si: 0, ref: 'D2:D5' },
  D3: { v: 600, si: 0 },
  D4: { v: 1000, si: 0 },
  D5: { v: 800, si: 0 },
  E1: { f: 'SUM(B2:B5*B2:B5)', v: 300000, ref: 'E1' },
  E2: { f: 'SUM(Items[Cost])', v: 15 },
  E3: { f: '_xlfn.NOTINUNIVER(B2)*TaxRate', v: 42 },
  E4: { f: 'E3+1', v: 43 },
  E5: { f: 'B2*Loaded', v: 500 },
  E6: { f: "SUM(Items['# Left])+B2", v: 409 },
  E7: { f: 'SUM(Rates:Stock!B2)', v: 5 },
  E8: { f: '_xlfn.CONCAT(A2:A5)', v: 'cadb' },
  F1: { f: 'B2:B4*2', v: 800, ref: 'F1:F3' },
  F2: 200,
  F3: 600,
  G1: { f: '_xlfn._xlws.SORT(B2:B5)', v: 100, ref: 'G1:G4', cm: true },
  G2: 200,
  G3: 300,
  G4: 400,
  H1: { f: 'Rates!A1*B2+Stock!$B$2', v: 105 },
  H2: { f: 'IF(B2&gt;300,"A1:B2",Ledger!B3)', v: 'A1:B2' },
  H3: { f: 'SUM(B:B)', v: 1000 },
}

const RATES: Record<string, FileCell> = {
  A1: 0.25,
  A2: { f: 'SUM(Ledger!B2:B5)', v: 1000 },
  A3: { f: 'A1*2', v: 0.5 },
  A4: { f: 'Ledger!C7+Stock!B3', v: 254 },
}

const STOCK: Record<string, FileCell> = {
  A1: 'Item',
  B1: 'Cost',
  C1: '# Left',
  A2: 'x',
  B2: 5,
  C2: 2,
  A3: 'y',
  B3: 4,
  C3: 3,
  A4: 'z',
  B4: 6,
  C4: 4,
  E2: { f: 'B2*C2', v: 10 },
  E3: { f: 'SUM(E2,Ledger!$B$2)', v: 410 },
}

/** `more` are cells of the first sheet, `inStock` of the last, which has the table. */
export function trickyBook(
  more: Record<string, FileCell> = {},
  moreNames: Record<string, string> = {},
  inStock: Record<string, FileCell> = {},
): Uint8Array {
  const type = (part: string, kind: string) =>
    `<Override PartName="/xl/${part}.xml" ContentType="${SML}.${kind}+xml"/>`
  const relation = (id: number, kind: string, target: string) =>
    `<Relationship Id="rId${id}" Type="${REL}/${kind}" Target="${target}"/>`
  const relations = (inner: string) =>
    `${HEAD}<Relationships xmlns="${PKG}/relationships">${inner}</Relationships>`
  const names = [
    ['Costs', 'Stock!$B$2:$B$4'],
    ['Loaded', 'Rates!$A$1+1'],
    ['TaxRate', 'Rates!$A$1'],
    ...Object.entries(moreNames),
  ]
  const parts: Record<string, string> = {
    '[Content_Types].xml': `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${type('workbook', 'sheet.main')}${[1, 2, 3].map((n) => type(`worksheets/sheet${n}`, 'worksheet')).join('')}${type('tables/table1', 'table')}${type('metadata', 'sheetMetadata')}</Types>`,
    '_rels/.rels': relations(relation(1, 'officeDocument', 'xl/workbook.xml')),
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${['Ledger', 'Rates', 'Stock'].map((name, n) => `<sheet name="${name}" sheetId="${n + 1}" r:id="rId${n + 1}"/>`).join('')}</sheets><definedNames>${names.map(([name, text]) => `<definedName name="${name}">${text}</definedName>`).join('')}</definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': relations(
      [1, 2, 3].map((n) => relation(n, 'worksheet', `worksheets/sheet${n}.xml`)).join('') +
        relation(4, 'sheetMetadata', 'metadata.xml'),
    ),
    'xl/metadata.xml': `${HEAD}<metadata xmlns="${MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`,
    'xl/worksheets/sheet1.xml': sheetXml({ ...LEDGER, ...more }),
    'xl/worksheets/sheet2.xml': sheetXml(RATES),
    'xl/worksheets/sheet3.xml': sheetXml(
      { ...STOCK, ...inStock },
      '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
    ),
    'xl/worksheets/_rels/sheet3.xml.rels': relations(relation(1, 'table', '../tables/table1.xml')),
    'xl/tables/table1.xml': `${HEAD}<table xmlns="${MAIN}" id="1" name="Items" displayName="Items" ref="A1:C4" totalsRowShown="0"><autoFilter ref="A1:C4"/><tableColumns count="3"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Cost"/><tableColumn id="3" name="# Left"/></tableColumns></table>`,
  }
  return zipSync(
    Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])),
  )
}
