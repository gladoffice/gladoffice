// SPDX-License-Identifier: Apache-2.0
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { madeWorkbook } from './edit-workbook'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** The made workbook with table Sales over A1:B10, columns Item and Amount; `before` stands
 *  before the tables of Data, `names` are its defined names, `criteria` the table's filter. */
export function withTable(before = '', names = '', criteria = ''): Uint8Array {
  const files = Object.fromEntries(
    Object.entries(
      unzipSync(
        madeWorkbook(`${before}<tableParts count="1"><tablePart r:id="rId1"/></tableParts>`),
      ),
    ).map(([name, bytes]) => [name, strFromU8(bytes)]),
  )
  const edit = (name: string, change: (xml: string) => string) => {
    files[name] = change(files[name]!)
  }
  for (const [cell, header] of [
    ['A1', 'Item'],
    ['B1', 'Amount'],
  ])
    edit('xl/worksheets/sheet1.xml', (xml) =>
      xml.replace(
        new RegExp(`<c r="${cell}">.*?</c>`),
        () => `<c r="${cell}" t="inlineStr"><is><t>${header}</t></is></c>`,
      ),
    )
  if (names)
    edit('xl/workbook.xml', (xml) =>
      xml.replace('</sheets>', (close) => `${close}<definedNames>${names}</definedNames>`),
    )
  files['xl/tables/table1.xml'] =
    `<table xmlns="${MAIN}" id="1" name="Sales" displayName="Sales" ref="A1:B10" totalsRowShown="0"><autoFilter ref="A1:B10">${criteria}</autoFilter><tableColumns count="2"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Amount"/></tableColumns></table>`
  files['xl/worksheets/_rels/sheet1.xml.rels'] =
    `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/table" Target="../tables/table1.xml"/></Relationships>`
  edit('[Content_Types].xml', (xml) =>
    xml.replace(
      '</Types>',
      () =>
        '<Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>',
    ),
  )
  return zipSync(
    Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(xml)])),
  )
}

export const SHEET = 'xl/worksheets/sheet1.xml'
export const tablePart = (at: number) => `xl/tables/table${at + 1}.xml`

/** Two tables of two columns, One and Two; row n of columns A to D holds 10n to 10n + 3. */
export function withTables(refs: [string, string], criteria = ['', ''], own = ''): Uint8Array {
  const files = unzipSync(
    madeWorkbook(
      `${own}<tableParts count="2"><tablePart r:id="rId1"/><tablePart r:id="rId2"/></tableParts>`,
    ),
  )
  const edit = (name: string, change: (xml: string) => string) => {
    files[name] = strToU8(change(files[name] ? strFromU8(files[name]) : ''))
  }
  for (const [at, ref] of refs.entries()) {
    const [, column, row] = /^([A-Z])(\d+)/.exec(ref)!
    const cells = [column!, String.fromCharCode(column!.charCodeAt(0) + 1)]
    for (const [n, cell] of cells.entries())
      edit(SHEET, (xml) =>
        xml.replace(
          new RegExp(`<c r="${cell}${row}">.*?</c>`),
          `<c r="${cell}${row}" t="inlineStr"><is><t>H${n + 1}</t></is></c>`,
        ),
      )
    const name = ['One', 'Two'][at]
    edit(
      tablePart(at),
      () =>
        `<table xmlns="${MAIN}" id="${at + 1}" name="${name}" displayName="${name}" ref="${ref}"><autoFilter ref="${ref}">${criteria[at]}</autoFilter><tableColumns count="2"><tableColumn id="1" name="H1"/><tableColumn id="2" name="H2"/></tableColumns></table>`,
    )
    edit('[Content_Types].xml', (xml) =>
      xml.replace(
        '</Types>',
        `<Override PartName="/${tablePart(at)}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/></Types>`,
      ),
    )
  }
  edit(
    'xl/worksheets/_rels/sheet1.xml.rels',
    () =>
      `<Relationships xmlns="${PACKAGE}/relationships">${[1, 2].map((n) => `<Relationship Id="rId${n}" Type="${OFFICE}/table" Target="../tables/table${n}.xml"/>`).join('')}</Relationships>`,
  )
  return zipSync(files)
}
