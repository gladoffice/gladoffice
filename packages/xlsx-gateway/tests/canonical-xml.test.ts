// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The canonical reader of the parts a save touches (docs/spec/editors/spreadsheet.md,
// Canonical parts): the pipeline's own spelling, or a refusal naming the part.
import { describe, expect, it } from 'vitest'
import {
  canonicalPart,
  NonCanonicalPart,
  packagePart,
  relationshipTargets,
} from '../src/glad/canonical-xml'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'
const sheet = (rows: string, attrs = '') =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="${MAIN}"${attrs}><sheetData>${rows}</sheetData></worksheet>`

describe('canonicalPart', () => {
  it('returns a canonical part as the same string', () => {
    const xml = sheet('<row r="1"><c r="A1" t="s"><v>0</v></c></row>')
    expect(canonicalPart(xml, 'xl/worksheets/sheet1.xml')).toBe(xml)
  })

  it('re-spells quotes, spaces, references, end tags and CDATA', () => {
    const xml = sheet(
      `<row r = '1'><c r="A1"><v>1</v></c ><c  r="B1" t="inlineStr"><is><t><![CDATA[a<b]]></t></is></c><c r="C1" s="&#50;" /></row>`,
    )
    expect(canonicalPart(xml, 'p')).toBe(
      sheet(
        '<row r="1"><c r="A1"><v>1</v></c><c r="B1" t="inlineStr"><is><t>a&lt;b</t></is></c><c r="C1" s="2"/></row>',
      ),
    )
  })

  it('a raw line break in a value is the space XML reads; a referenced one stays a reference', () => {
    const xml = sheet('<row r="1"><c r="A1"><f t="array" ref="A1:\nA2" aca="&#10;"/></c></row>')
    expect(canonicalPart(xml, 'p')).toBe(
      sheet('<row r="1"><c r="A1"><f t="array" ref="A1: A2" aca="&#10;"/></c></row>'),
    )
  })

  it.each([
    ['a comment', sheet('<!-- x --><row r="1"/>')],
    ['a processing instruction', sheet('<?hint x?><row r="1"/>')],
    ['a processing instruction', `<?hint <tag/> ?>${sheet('')}`],
    ['a doctype', `<!DOCTYPE worksheet>${sheet('')}`],
    ['a prefixed element <x:row>', sheet(`<x:row xmlns:x="${MAIN}" r="1"/>`)],
    [
      'a <f> inside mc:AlternateContent',
      sheet(
        '<row r="1"><c r="B1"><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="x"><f>A1*2</f></mc:Choice><mc:Fallback><f>A1*2</f></mc:Fallback></mc:AlternateContent><v>4</v></c></row>',
      ),
    ],
    // Codex review 12, P1-6: a whole sheetData per alternative
    [
      'a <sheetData> inside mc:AlternateContent',
      `<worksheet xmlns="${MAIN}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:AlternateContent><mc:Choice Requires="x"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></mc:Choice><mc:Fallback><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></mc:Fallback></mc:AlternateContent></worksheet>`,
    ],
    ['markup the reader cannot read', sheet('<row r="1" r="2"/>')],
  ])('refuses %s', (reason, xml) => {
    expect(() => canonicalPart(xml, 'xl/worksheets/sheet1.xml')).toThrow(NonCanonicalPart)
    expect(() => canonicalPart(xml, 'xl/worksheets/sheet1.xml')).toThrow(
      `(${reason} in xl/worksheets/sheet1.xml)`,
    )
  })

  it('keeps an mc:AlternateContent around other vocabularies only', () => {
    // Excel writes x15ac:absPath this way in about a third of the corpus's workbooks
    const xml = `<workbook xmlns="${MAIN}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:AlternateContent><mc:Choice Requires="x15"><x15ac:absPath xmlns:x15ac="http://schemas.microsoft.com/office/spreadsheetml/2010/11/ac" url="C:\\"/></mc:Choice></mc:AlternateContent><sheets/></workbook>`
    expect(canonicalPart(xml, 'xl/workbook.xml')).toBe(xml)
  })

  // the object markup Excel writes this way (16 corpus worksheets with form controls, 4
  // with comments, OLE objects), which no save rewrites inside; a data validation's
  // formula in a Fallback refuses, as the structure pass would shift it alone
  it('keeps the object markup Excel writes inside mc:AlternateContent, and nothing else', () => {
    const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
    const sheet = (inner: string) =>
      `<worksheet xmlns="${MAIN}" xmlns:mc="${MC}"><sheetData/>${inner}</worksheet>`
    const choice = (inner: string, fallback = '') =>
      `<mc:AlternateContent><mc:Choice Requires="x14">${inner}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`
    const object = choice(
      '<oleObject progId="P" shapeId="1"><objectPr><anchor><from/><to/></anchor></objectPr></oleObject>',
      '<oleObject progId="P" shapeId="1"/>',
    )
    const control = choice(
      '<control shapeId="2" name="B"><controlPr><anchor><from/><to/></anchor></controlPr></control>',
      '<control shapeId="2" name="B"/>',
    )
    for (const xml of [
      sheet(`<oleObjects>${object}</oleObjects>`),
      sheet(`<controls>${control}</controls>`),
      sheet(choice(`<controls>${control}</controls>`)),
      sheet(
        choice('<legacyDrawing r:id="rId2"/>').replace(
          '<worksheet ',
          `<worksheet xmlns:r="${REL}" `,
        ),
      ),
    ])
      expect(canonicalPart(xml, 'p')).toBe(xml)
    const validation = sheet(
      `<dataValidations count="1"><dataValidation type="list" sqref="A1">${choice('', '<formula1>"1,2"</formula1>')}</dataValidation></dataValidations>`,
    )
    expect(() => canonicalPart(validation, 'p')).toThrow('a <formula1> inside mc:AlternateContent')
    // Codex review 13: an extension's <control> is no object, and a formula inside an
    // object is a value all the same
    const ext = sheet(
      choice('', '<ext:control xmlns:ext="urn:ext"><f>B1*2</f></ext:control>'),
    ).replace('<worksheet ', '<worksheet mc:Ignorable="ext" xmlns:ext="urn:ext" ')
    expect(() => canonicalPart(ext, 'p')).toThrow('a <f> inside mc:AlternateContent')
    const inside = sheet(
      `<controls>${choice('<control shapeId="2"><f>B1*2</f></control>')}</controls>`,
    )
    expect(() => canonicalPart(inside, 'p')).toThrow('a <f> inside mc:AlternateContent')
  })

  it('refuses a calcPr inside mc:AlternateContent', () => {
    const xml =
      `<workbook xmlns="${MAIN}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><sheets/>` +
      '<mc:AlternateContent><mc:Choice Requires="x"><calcPr calcId="1"/></mc:Choice><mc:Fallback/></mc:AlternateContent></workbook>'
    expect(() => canonicalPart(xml, 'xl/workbook.xml')).toThrow(
      'a <calcPr> inside mc:AlternateContent',
    )
  })

  it('refuses a prefixed workbook and prefixed relationships', () => {
    expect(() =>
      canonicalPart(`<x:workbook xmlns:x="${MAIN}"><x:sheets/></x:workbook>`, 'xl/workbook.xml'),
    ).toThrow(NonCanonicalPart)
    expect(() =>
      canonicalPart(`<p:Relationships xmlns:p="${PKG}"/>`, 'xl/_rels/workbook.xml.rels'),
    ).toThrow(NonCanonicalPart)
  })
})

// build-26 coordinator decision: the workbook and the relationships parts fall back to the
// namespace-aware writers (docs/spec/editors/spreadsheet.md)
describe('packagePart', () => {
  const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
  const path = 'xl/workbook.xml'
  it('packagePart keeps what the writers handle and refuses the rest', () => {
    const plain = `<workbook xmlns="${MAIN}" title='a'><sheets/></workbook>`
    expect(packagePart(plain, path)).toEqual({ text: canonicalPart(plain, path) })
    const commented = `<?xml version="1.0"?><!-- x --><workbook xmlns="${MAIN}"><?app hint?><sheets/></workbook>`
    expect(packagePart(commented, path)).toEqual({ text: commented, kept: 'markup' })
    const prefixed = `<p:Relationships xmlns:p="${PKG}"/>`
    expect(packagePart(prefixed, 'xl/_rels/workbook.xml.rels')).toEqual({
      text: prefixed,
      kept: 'spelling',
    })
    const name = '<definedName name="Total">Data!$A$1</definedName>'
    const held = `<workbook xmlns="${MAIN}" xmlns:mc="${MC}"><sheets/><definedNames><mc:AlternateContent><mc:Choice Requires="x">${name}</mc:Choice><mc:Fallback>${name}</mc:Fallback></mc:AlternateContent></definedNames></workbook>`
    expect(packagePart(held, path)).toEqual({ text: held, kept: 'spelling' })
    // a comment wins over a spelling: the part goes as written
    expect(packagePart(`<!-- x -->${prefixed}`, 'xl/_rels/workbook.xml.rels').kept).toBe('markup')
    expect(() =>
      packagePart(
        `<workbook xmlns="${MAIN}" xmlns:mc="${MC}"><mc:AlternateContent><mc:Fallback><sheets/></mc:Fallback></mc:AlternateContent></workbook>`,
        path,
      ),
    ).toThrow('a <sheets> inside mc:AlternateContent')
    expect(() => packagePart(`<!DOCTYPE workbook><workbook xmlns="${MAIN}"/>`, path)).toThrow(
      'a doctype',
    )
  })
})

describe('relationshipTargets', () => {
  const rels = (body: string) => `<Relationships xmlns="${PKG}">${body}</Relationships>`
  const rel = (id: string, type: string, target: string) =>
    `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`

  it('resolves targets from the part the relationships describe', () => {
    expect(
      relationshipTargets(
        rels(
          rel('rId1', 'worksheet', 'worksheets/sheet1.xml') +
            rel('rId2', 'worksheet', '/xl/worksheets/s2.xml'),
        ),
        'xl/_rels/workbook.xml.rels',
      ).map((r) => [r.id, r.part]),
    ).toEqual([
      ['rId1', 'xl/worksheets/sheet1.xml'],
      ['rId2', 'xl/worksheets/s2.xml'],
    ])
  })

  // build-26 coordinator decision: relationships are read by namespace, as the writers read them
  it('reads past a comment, never a commented relationship', () => {
    const path = 'xl/_rels/workbook.xml.rels'
    expect(
      relationshipTargets(
        rels(
          `<!--${rel('rId1', 'worksheet', 'worksheets/sheet2.xml')}-->` +
            rel('rId1', 'worksheet', 'worksheets/sheet1.xml'),
        ),
        path,
      ).map((target) => target.part),
    ).toEqual(['xl/worksheets/sheet1.xml'])
  })

  it('a target that names no part names none, and is no refusal', () => {
    expect(
      relationshipTargets(
        rels(rel('rId1', 'customXml', '../customXml/item1.xml') + rel('rId2', 'x', 'a/%ZZ.xml')),
        '_rels/.rels',
      ).map((r) => r.part),
    ).toEqual(['customXml/item1.xml', undefined])
  })

  it('refuses a duplicate Id and two workbooks', () => {
    const path = 'xl/_rels/workbook.xml.rels'
    expect(() =>
      relationshipTargets(
        rels(rel('rId1', 'worksheet', 'a.xml') + rel('rId1', 'worksheet', 'b.xml')),
        path,
      ),
    ).toThrow('two relationships with Id rId1')
    expect(() =>
      relationshipTargets(
        rels(
          rel('rId1', 'officeDocument', 'xl/workbook.xml') +
            rel('rId2', 'officeDocument', 'xl/other.xml'),
        ),
        '_rels/.rels',
      ),
    ).toThrow('two officeDocument relationships')
  })
})
