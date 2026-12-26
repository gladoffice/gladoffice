// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Attribute edits in worksheet and workbook XML go through one tag reader
// (@gladoffice/platform/xml-tag): either quote style, character references, comments
// skipped, prefixes resolved by binding (docs/spec/editors/spreadsheet.md, XML edits).
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { readXmlTags } from '@gladoffice/platform/xml-tag'
import {
  createBufferEntrySource,
  planCellEditsToXlsx,
  type CellEdit,
} from '../src/gateway/xlsx-gateway'
import { normalizeOoxmlPartPrefix } from '../src/gateway/xlsx-namespace'
import { NonCanonicalPart } from '../src/glad/canonical-xml'
import { patchFormulaCachedValue } from '../src/glad/formula-cells'
import { ensureFullCalcOnLoad, hasFullCalcOnLoad } from '../src/glad/full-calc'
import {
  formulaResultsRemoved,
  workbookWithFullCalc,
  type BatchCells,
} from '../src/glad/formula-results'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

/** A one-sheet package ('Data') whose sheetData holds `rows`; `sheet` replaces the whole part. */
async function book(rows: string, sheet?: string): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    sheet ??
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

/** The saved worksheet part after `edits`, as the browser and the CLI plan it. */
async function savedSheet(
  bytes: Buffer,
  edits: readonly CellEdit[],
  part = 'xl/worksheets/sheet1.xml',
): Promise<string> {
  const plan = await planCellEditsToXlsx(await createBufferEntrySource(bytes), edits)
  const xml = plan.replaced.get(part)
  if (xml === undefined) throw new Error(`${part} was not rewritten`)
  return xml
}

const valueEdit = (sheetName: string, address: string, value: number): CellEdit => {
  const column = address.charCodeAt(0) - 65
  const row = Number(address.slice(1)) - 1
  return { sheetName, row, column, writeValue: true, cell: { value } }
}

const cellOf = (xml: string, address: string) =>
  new RegExp(`<c\\b[^>]*\\br=["']${address}["'][^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xml)?.[0]

describe('cell edits through the planner', () => {
  it('a recovery save of a cell with a single-quoted r writes one r', async () => {
    const xml = await savedSheet(
      await book(`<row r='20'><c r='A20'><v>5</v></c><c r='B20'><f>A20+1</f><v>2</v></c></row>`),
      [valueEdit('Data', 'A20', 6)],
    )
    expect(readXmlTags(xml)).not.toBeNull()
    const b20 = cellOf(xml, 'B20')!
    expect(b20.match(/\sr=/g)).toHaveLength(1)
    expect(b20).toContain('<f>A20+1</f>')
    expect(cellOf(xml, 'A20')).toContain('<v>6</v>')
  })

  it('overwriting an array anchor removes its former spill cells', async () => {
    const bytes = fs.readFileSync(
      path.join(__dirname, '../../../fixtures/sheets/12-dynamic-arrays-errors.xlsx'),
    )
    const xml = await savedSheet(bytes, [valueEdit('Dynamic arrays', 'M2', 42)])
    expect(cellOf(xml, 'M2')).toContain('<v>42</v>')
    expect(cellOf(xml, 'M2')).not.toContain('<f')
    for (const address of ['M3', 'M4', 'M5', 'M6']) expect(cellOf(xml, address)).toBeUndefined()
    // a single-quoted anchor, in a synthetic part
    const quoted = await savedSheet(
      await book(
        `<row r="1"><c r="A1"><f t='array' ref='A1:A3'>SEQUENCE(3)</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row><row r="3"><c r="A3"><v>3</v></c><c r="B3"><v>9</v></c></row>`,
      ),
      [valueEdit('Data', 'A1', 7)],
    )
    expect(cellOf(quoted, 'A2')).toBeUndefined()
    expect(cellOf(quoted, 'A3')).toBeUndefined()
    expect(cellOf(quoted, 'B3')).toContain('<v>9</v>')
  })

  it('overwriting a shared-formula master gives each follower its own formula', async () => {
    const xml = await savedSheet(
      await book(
        `<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t='shared' si='1' ref='B1:B3'>A1*2</f><v>2</v></c></row>` +
          `<row r="2"><c r="A2"><v>2</v></c><c r="B2"><f t='shared' si='1'/><v>4</v></c></row>` +
          `<row r="3"><c r="A3"><v>3</v></c><c r="B3"><f t="shared" si="1"/><v>6</v></c></row>`,
      ),
      [valueEdit('Data', 'B1', 0)],
    )
    expect(cellOf(xml, 'B2')).toContain('<f>A2*2</f>')
    expect(cellOf(xml, 'B3')).toContain('<f>A3*2</f>')
    expect(xml).not.toMatch(/t=["']shared["']/)
  })
})

describe('the cached value of a formula cell', () => {
  it('replaces a single-quoted type rather than writing a second one', () => {
    const cell = `<c r="B1" t='str'><f>IF(A1,"yes","no")</f><v>yes</v></c>`
    expect(patchFormulaCachedValue(cell, 'B1', 'no')).toBe(
      `<c r="B1" t="str"><f>IF(A1,"yes","no")</f><v>no</v></c>`,
    )
    expect(patchFormulaCachedValue(cell, 'B1', 3)).toBe(
      `<c r="B1"><f>IF(A1,"yes","no")</f><v>3</v></c>`,
    )
  })

  it('removes the value and its type for no result', () => {
    expect(patchFormulaCachedValue(`<c r='B1' s="2" t="n"><f>A1</f><v>1</v></c>`, 'B1', null)).toBe(
      `<c r='B1' s="2"><f>A1</f></c>`,
    )
  })

  it('a refreshed cell keeps CT_Cell child order', () => {
    const cell = `<c r="B1"><f>A1</f><v>1</v><extLst><ext uri="x"/></extLst></c>`
    expect(patchFormulaCachedValue(cell, 'B1', 7)).toBe(
      `<c r="B1"><f>A1</f><v>7</v><extLst><ext uri="x"/></extLst></c>`,
    )
    expect(patchFormulaCachedValue(`<c r="B1"><f>A1</f><extLst/></c>`, 'B1', 7)).toBe(
      `<c r="B1"><f>A1</f><v>7</v><extLst/></c>`,
    )
  })

  it('never touches an array or data-table formula, however its type is spelled', () => {
    for (const cell of [
      `<c r="A20"><f t="arr&#97;y" ref="A20">SEQUENCE(2)</f><v/></c>`,
      `<c r="A20"><f t='array' ref='A20'>SEQUENCE(2)</f><v>1</v></c>`,
      `<c r="A20"><f t="dataTable" ref="A20:B3" dt2D="1" r1="A1" r2="B1"/><v>4</v></c>`,
    ]) {
      expect(patchFormulaCachedValue(cell, 'A20', 42)).toBe(cell)
      expect(patchFormulaCachedValue(cell, 'A20', null)).toBe(cell)
    }
  })
})

describe('fullCalcOnLoad', () => {
  const workbook = (calc: string) =>
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets>${calc}</workbook>`

  it('sets the real calcPr, never one in a comment', () => {
    const xml = workbook(`<!-- <calcPr/> example --><calcPr fullCalcOnLoad="0"/>`)
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toContain('<!-- <calcPr/> example -->')
    expect(out).toContain('<calcPr fullCalcOnLoad="1"/>')
    expect(hasFullCalcOnLoad(out)).toBe(true)
    expect(hasFullCalcOnLoad(xml)).toBe(false)
  })

  it('sets a calcPr in a locally bound prefix, never adding a second one', () => {
    const xml = workbook(`<x:calcPr xmlns:x='${MAIN}' fullCalcOnLoad='0'/>`)
    const out = ensureFullCalcOnLoad(xml)
    expect(out.match(/calcPr/g)).toHaveLength(1)
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  // build-26 coordinator decision: the namespace-aware calcPr writer marks a prefixed
  // workbook or one with a comment as written
  it('a workbook written with a SpreadsheetML prefix or a comment is marked as written', () => {
    const prefixed = `<x:workbook xmlns:x='${MAIN}'><x:sheets/></x:workbook>`
    expect(workbookWithFullCalc(prefixed, 'xl/workbook.xml')).toBe(
      `<x:workbook xmlns:x='${MAIN}'><x:sheets/><x:calcPr fullCalcOnLoad="1"/></x:workbook>`,
    )
    const commented = `<workbook xmlns="${MAIN}"><!-- <calcPr/> --><sheets/></workbook>`
    expect(workbookWithFullCalc(commented, 'xl/workbook.xml')).toBe(
      `<workbook xmlns="${MAIN}"><!-- <calcPr/> --><sheets/><calcPr fullCalcOnLoad="1"/></workbook>`,
    )
  })

  it('calcPr is created in schema order, after externalReferences and definedNames', () => {
    const external = `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets><externalReferences><externalReference r:id="rId2"/></externalReferences><pivotCaches/><extLst/></workbook>`
    expect(ensureFullCalcOnLoad(external)).toContain(
      `</externalReferences><calcPr fullCalcOnLoad="1"/><pivotCaches/>`,
    )
    const named = `<workbook xmlns="${MAIN}"><sheets/><definedNames><definedName name="x">1</definedName></definedNames></workbook>`
    expect(ensureFullCalcOnLoad(named)).toContain(
      `</definedNames><calcPr fullCalcOnLoad="1"/></workbook>`,
    )
  })

  it('a strict-namespace workbook gets fullCalcOnLoad', () => {
    const xml = `<workbook xmlns="${STRICT}"><sheets/><calcPr calcId="1"/></workbook>`
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toContain(`<calcPr calcId="1" fullCalcOnLoad="1"/>`)
    expect(hasFullCalcOnLoad(out)).toBe(true)
    expect(
      hasFullCalcOnLoad(ensureFullCalcOnLoad(`<workbook xmlns="${STRICT}"><sheets/></workbook>`)),
    ).toBe(true)
  })

  it('a manual calculation mode is kept with fullCalcOnLoad set', () => {
    const out = ensureFullCalcOnLoad(workbook(`<calcPr calcMode='manual'/>`))
    expect(out).toContain(`<calcPr calcMode='manual' fullCalcOnLoad="1"/>`)
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  it('leaves markup it cannot read unchanged, and says the flag is not set', () => {
    const xml = workbook('<calcPr fullCalcOnLoad="0"')
    expect(ensureFullCalcOnLoad(xml)).toBe(xml)
    expect(hasFullCalcOnLoad(xml)).toBe(false)
  })
})

describe('namespace prefixes', () => {
  it('normalizes a root prefix bound in single quotes', () => {
    const xml = `<x:workbook xmlns:x='${MAIN}'><x:sheets/><x:calcPr fullCalcOnLoad="0"/></x:workbook>`
    const out = normalizeOoxmlPartPrefix(xml)
    expect(out).toContain('<calcPr fullCalcOnLoad="0"/>')
    expect(out).toMatch(new RegExp(`<workbook xmlns="${MAIN}"`))
  })

  it('leaves a part alone where the prefix is bound to another namespace inside', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}"><x:sheets/><x:extra xmlns:x='urn:other'/></x:workbook>`
    expect(normalizeOoxmlPartPrefix(xml)).toBe(xml)
  })

  it('a processing instruction before the root is left alone', () => {
    const xml = `<?xml version="1.0"?><?app <x:hint/> ?><!-- <x:sheets/> --><x:workbook xmlns:x="${MAIN}"><x:sheets/><![CDATA[<x:c/>]]></x:workbook>`
    const out = normalizeOoxmlPartPrefix(xml)
    expect(out).toBe(
      `<?xml version="1.0"?><?app <x:hint/> ?><!-- <x:sheets/> --><workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets/><![CDATA[<x:c/>]]></workbook>`,
    )
  })

  it('an unprefixed element of another namespace keeps the part unnormalized', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}"><x:sheets/><x:extLst><x:ext uri="u"><payload/></x:ext></x:extLst></x:workbook>`
    expect(normalizeOoxmlPartPrefix(xml)).toBe(xml)
  })

  it('binds r: once on the root, whatever quotes the input used', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}" xmlns:r='${REL}'><x:sheets/></x:workbook>`
    const root = /<workbook\b[^>]*>/.exec(normalizeOoxmlPartPrefix(xml))?.[0] ?? ''
    expect(root.match(/xmlns:r/g)).toHaveLength(1)
  })

  // Codex review 10: a prefix named in an attribute value is still in use
  it('keeps a prefix binding that mc:Choice Requires or mc:Ignorable still names', () => {
    const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
    const xml = `<x:workbook xmlns:x="${MAIN}" xmlns:mc="${MC}" mc:Ignorable="x"><x:sheets/><mc:AlternateContent><mc:Choice Requires="x"><x:calcPr calcId="1"/></mc:Choice><mc:Fallback/></mc:AlternateContent></x:workbook>`
    const out = normalizeOoxmlPartPrefix(xml)
    expect(out).toContain(`xmlns:x="${MAIN}"`)
    expect(out).toContain('<mc:Choice Requires="x"><calcPr calcId="1"/>')
  })

  const linkSave = async (sheet: string) =>
    planCellEditsToXlsx(
      await createBufferEntrySource(await book('', sheet)),
      [],
      [],
      [],
      undefined,
      [],
      [{ sheetName: 'Data', edits: [{ row: 0, column: 0, target: 'https://example.com/' }] }],
    )

  it('a processing instruction before the root refuses the save', async () => {
    const sheet = `<?xml version="1.0" encoding="UTF-8"?><?hint <tag/> ?><worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`
    await expect(linkSave(sheet)).rejects.toThrow(NonCanonicalPart)
    await expect(linkSave(sheet)).rejects.toThrow('a processing instruction')
  })

  it('binds r: on the root of a canonical worksheet for a new hyperlink', async () => {
    const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`
    const xml = (await linkSave(sheet)).replaced.get('xl/worksheets/sheet1.xml')!
    const tags = readXmlTags(xml)!
    expect(tags[0]!.attributes.some((a) => a.name === 'xmlns:r' && a.value === REL)).toBe(true)
    const link = tags.find((tag) => tag.local === 'hyperlink')!
    expect(link.attributes.find((a) => a.name.endsWith(':id'))?.name).toBe('r:id')
  })

  // Codex review 11: r bound to another namespace would give the new hyperlink a wrong r:id
  it('a worksheet that binds r to another namespace refuses a new hyperlink', async () => {
    const sheet = `<worksheet xmlns="${MAIN}" xmlns:r="urn:foreign"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`
    await expect(linkSave(sheet)).rejects.toThrow(NonCanonicalPart)
    await expect(linkSave(sheet)).rejects.toThrow('the prefix r bound to urn:foreign')
    // Codex review 12: the refusal names the part
    await expect(linkSave(sheet)).rejects.toThrow('xl/worksheets/sheet1.xml')
  })
})

describe('the edit path reads every spelling with the tag reader (Codex review 10)', () => {
  const FIXTURE = path.join(__dirname, '../../../fixtures/sheets/12-dynamic-arrays-errors.xlsx')
  /** The dynamic-array fixture with its first worksheet passed through `change`. */
  async function fixtureWith(change: (xml: string) => string): Promise<Buffer> {
    const zip = await JSZip.loadAsync(fs.readFileSync(FIXTURE))
    const part = 'xl/worksheets/sheet1.xml'
    const before = await zip.file(part)!.async('string')
    const after = change(before)
    expect(after).not.toBe(before)
    zip.file(part, after)
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  }
  const formulaEdit = (address: string, formula: string): CellEdit => ({
    sheetName: 'Dynamic arrays',
    row: Number(address.slice(1)) - 1,
    column: address.charCodeAt(0) - 65,
    writeValue: true,
    cell: { value: null, formula },
  })
  const anchor = '<c r="M2" cm="1"><f t="array" ref="M2:M6">'

  it('a cell written with whitespace around = keeps one r', async () => {
    const bytes = await fixtureWith((xml) =>
      xml.replace('<c r="M2" cm="1">', '<c r = "M2" cm="1">'),
    )
    const xml = await savedSheet(bytes, [valueEdit('Dynamic arrays', 'A20', 5)])
    expect(readXmlTags(xml)).not.toBeNull()
    expect(xml.match(/\sr\s*=\s*["']M2["']/g)).toHaveLength(1)
  })

  it('a worksheet with a comment refuses the save', async () => {
    const bytes = await book(
      `<row r="1"><!-- <c r="B1"><f t="array" ref="B1:B2"/></c> --><c r="B1"><v>1</v></c></row>` +
        `<row r="2"><c r="B2"><v>42</v></c></row>`,
    )
    await expect(savedSheet(bytes, [valueEdit('Data', 'B1', 5)])).rejects.toThrow(
      '(a comment in xl/worksheets/sheet1.xml)',
    )
  })

  // Codex review 11, P1-1: `</c >` read by a pattern as no end tag erased the next cell
  it('an end tag with a space is re-spelled and the next cell survives', async () => {
    const xml = await savedSheet(
      await book(`<row r="1"><c r="A1"><v>1</v></c ><c r="B1"><v>2</v></c ></row >`),
      [valueEdit('Data', 'A1', 5)],
    )
    expect(cellOf(xml, 'A1')).toContain('<v>5</v>')
    expect(cellOf(xml, 'B1')).toBe('<c r="B1"><v>2</v></c>')
    expect(xml).not.toMatch(/<\/\w+\s+>/)
  })

  // Codex review 11, P1-6: a formula the save cannot see inside mc:AlternateContent
  it('a cell formula inside mc:AlternateContent refuses the save', async () => {
    const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
    const bytes = await book(
      `<row r="1"><c r="A1"><v>1</v></c><c r="B1"><mc:AlternateContent xmlns:mc="${MC}"><mc:Choice Requires="x"><f>A1*2</f></mc:Choice><mc:Fallback><f>A1*2</f></mc:Fallback></mc:AlternateContent><v>2</v></c></row>`,
    )
    await expect(savedSheet(bytes, [valueEdit('Data', 'A1', 5)])).rejects.toThrow(
      'a <f> inside mc:AlternateContent',
    )
  })

  // Codex review 11, P1-5: a commented-out relationship must not redirect the edit
  // build-26 coordinator decision: the relationships are read by namespace, past the comment
  it('a comment in the workbook relationships is read past, never followed', async () => {
    const zip = await JSZip.loadAsync(await book('<row r="1"><c r="A1"><v>1</v></c></row>'))
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><!-- <Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/other.xml"/> --><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    )
    const bytes = await zip.generateAsync({ type: 'nodebuffer' })
    expect(await savedSheet(bytes, [valueEdit('Data', 'A1', 5)])).toContain('<v>5</v>')
  })

  it('an anchor written with ref before t clears its former spill', async () => {
    const bytes = await fixtureWith((xml) =>
      xml.replace(anchor, '<c r="M2" cm="1"><f ref="M2:M6" t="array">'),
    )
    const xml = await savedSheet(bytes, [valueEdit('Dynamic arrays', 'M2', 42)])
    expect(cellOf(xml, 'M2')).toContain('<v>42</v>')
    for (const address of ['M3', 'M4', 'M5', 'M6']) expect(cellOf(xml, address)).toBeUndefined()
  })

  it('an anchor with a comment before its formula refuses the save', async () => {
    const bytes = await fixtureWith((xml) =>
      xml.replace(anchor, '<c r="M2" cm="1"><!-- spill --><f t="array" ref="M2:M6">'),
    )
    await expect(savedSheet(bytes, [valueEdit('Dynamic arrays', 'M2', 42)])).rejects.toThrow(
      NonCanonicalPart,
    )
  })

  it('a scalar formula over a spill anchor drops the extent and keeps the batch values', async () => {
    const xml = await savedSheet(fs.readFileSync(FIXTURE), [
      formulaEdit('M2', '=1+1'),
      valueEdit('Dynamic arrays', 'M3', 99),
    ])
    expect(cellOf(xml, 'M2')).toContain('<f>1+1</f>')
    expect(cellOf(xml, 'M2')).not.toMatch(/\bref=|t="array"/)
    expect(cellOf(xml, 'M3')).toContain('<v>99</v>')
    for (const address of ['M4', 'M5', 'M6']) expect(cellOf(xml, address)).toBeUndefined()
  })

  it('a worksheet with a SpreadsheetML prefix inside refuses the save', async () => {
    const bytes = await book(
      '',
      `<worksheet xmlns="${MAIN}" xmlns:s="${MAIN}"><sheetData>` +
        `<row r="1"><c r="A1"><v>1</v></c><c r="B1"><s:f t="shared" ref="B1:B2" si="1">A1*2</s:f><v>2</v></c></row>` +
        `<row r="2"><c r="A2"><v>2</v></c><c r="B2"><s:f t="shared" si="1"/><v>4</v></c></row>` +
        `</sheetData></worksheet>`,
    )
    await expect(savedSheet(bytes, [valueEdit('Data', 'B1', 0)])).rejects.toThrow(
      'a prefixed element <s:f>',
    )
  })

  it('overwriting a data-table master leaves its results to the values rule', async () => {
    const bytes = await book(
      `<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f t="dataTable" ref="B1:B2" dt2D="0" dtr="0" r1="A1"/><v>3</v></c></row>` +
        `<row r="2"><c r="B2" s="3"><v>4</v></c><c r="C2"><v>8</v></c></row>`,
    )
    const xml = await savedSheet(bytes, [valueEdit('Data', 'B1', 7)])
    expect(cellOf(xml, 'B1')).toContain('<v>7</v>')
    expect(cellOf(xml, 'C2')).toContain('<v>8</v>')
    const part = 'xl/worksheets/sheet1.xml'
    const zip = await JSZip.loadAsync(bytes)
    zip.file(part, xml)
    const saved = await createBufferEntrySource(await zip.generateAsync({ type: 'nodebuffer' }))
    const b2 = async (held?: BatchCells['held']) => {
      const batch: BatchCells = {
        written: new Map([['Data', [{ row: 0, column: 1 }]]]),
        structural: new Map(),
        renames: new Map(),
        ...(held && { held }),
      }
      const original = await createBufferEntrySource(bytes)
      const { replaced } = await formulaResultsRemoved(saved, original, batch)
      return cellOf(replaced.get(part) ?? xml, 'B2')
    }
    // the CLI clears them; the editor shows them, and so keeps them
    expect(await b2()).toBe('<c r="B2" s="3"></c>')
    expect(await b2(new Map())).toBe('<c r="B2" s="3"><v>4</v></c>')
  })

  it('a worksheet the reader cannot read fails the save with a clear error', async () => {
    const bytes = await book(`<row r='1'><c r='A1'><v>1</v></row>`)
    await expect(savedSheet(bytes, [valueEdit('Data', 'A1', 2)])).rejects.toThrow(
      '(markup the reader cannot read in xl/worksheets/sheet1.xml)',
    )
  })
})

describe('fullCalcOnLoad and markup compatibility (Codex review 11)', () => {
  it('a calcPr inside mc:AlternateContent refuses the save', () => {
    const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
    const xml = `<workbook xmlns="${MAIN}" xmlns:mc="${MC}"><sheets/><mc:AlternateContent><mc:Choice Requires="x15"><calcPr calcId="1"/></mc:Choice><mc:Fallback><calcPr calcId="1"/></mc:Fallback></mc:AlternateContent></workbook>`
    expect(() => workbookWithFullCalc(xml, 'xl/workbook.xml')).toThrow(
      '(a <calcPr> inside mc:AlternateContent in xl/workbook.xml)',
    )
  })
})

// Codex review 11, R6: another sheet's formulas shift only when that sheet reads canonically
describe('the structural pass over other sheets', () => {
  async function twoSheets(other: string): Promise<Buffer> {
    const zip = await JSZip.loadAsync(await book('<row r="1"><c r="A1"><v>1</v></c></row>'))
    zip.file(
      'xl/workbook.xml',
      `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/><sheet name="Other" sheetId="2" r:id="rId2"/></sheets></workbook>`,
    )
    zip.file(
      'xl/_rels/workbook.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/worksheet" Target="worksheets/sheet2.xml"/></Relationships>`,
    )
    zip.file('xl/worksheets/sheet2.xml', other)
    return zip.generateAsync({ type: 'nodebuffer' })
  }
  const insertRow = async (bytes: Buffer) =>
    planCellEditsToXlsx(
      await createBufferEntrySource(bytes),
      [],
      [{ sheetName: 'Data', ops: [{ kind: 'insert-rows', index: 0, count: 1 }] }],
    )

  it("shifts a canonical sheet's reference to the edited sheet", async () => {
    const plan = await insertRow(
      await twoSheets(
        `<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1"><f>Data!A1</f></c></row></sheetData></worksheet>`,
      ),
    )
    expect(plan.replaced.get('xl/worksheets/sheet2.xml')).toContain('<f>Data!A2</f>')
  })

  it('refuses a prefixed formula on another sheet instead of leaving it unshifted', async () => {
    const bytes = await twoSheets(
      `<worksheet xmlns="${MAIN}" xmlns:s="${MAIN}"><sheetData><row r="1"><c r="A1"><s:f>Data!A1</s:f></c></row></sheetData></worksheet>`,
    )
    await expect(insertRow(bytes)).rejects.toThrow(
      'a prefixed element <s:f> in xl/worksheets/sheet2.xml',
    )
  })
})
