// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import {
  officeKind,
  repairDocx,
  repairPackage,
  repairPptx,
  repairXlsx,
  type Parts,
} from '../src/index'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
const WP = 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
const PIC = 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'
const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const CT = (extra = '') =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${extra}</Types>`
const DOC_CT =
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
const body = (inner: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><w:document ${W} ${WP} ${A} ${PIC} ${R}><w:body>${inner}</w:body></w:document>`
const docx = (inner: string, extra: Parts = {}): Parts => ({
  '[Content_Types].xml': strToU8(CT(DOC_CT)),
  '_rels/.rels': strToU8(ROOT_RELS),
  'word/document.xml': strToU8(body(inner)),
  ...extra,
})
const text = (parts: Parts, name: string) => strFromU8(parts[name]!)

describe('repairDocx', () => {
  it('leaves a conformant document untouched', () => {
    expect(
      repairDocx(
        docx(
          '<w:p><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr><w:r><w:t>Hi</w:t></w:r></w:p>',
        ),
      ),
    ).toEqual({})
  })

  it('puts paragraph properties in schema order', () => {
    const out = repairDocx(
      docx(
        '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="0"/><w:pStyle w:val="A"/></w:pPr></w:p>',
      ),
    )
    expect(text(out, 'word/document.xml')).toContain(
      '<w:pPr><w:pStyle w:val="A"/><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>',
    )
  })

  it('orders nested containers and keeps unknown children after their predecessor', () => {
    const out = repairDocx(
      docx(
        '<w:p><w:pPr><w:rPr><w:b/></w:rPr><w:ind w:left="1"/><w:x14 /><w:pStyle w:val="A"/></w:pPr></w:p>',
      ),
    )
    expect(text(out, 'word/document.xml')).toContain(
      '<w:pPr><w:pStyle w:val="A"/><w:ind w:left="1"/><w:x14 /><w:rPr><w:b/></w:rPr></w:pPr>',
    )
  })

  it('adds docPr, nvPicPr and spPr to a bare inline picture', () => {
    const pic = `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="100" cy="200"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    const xml = text(repairDocx(docx(pic)), 'word/document.xml')
    expect(xml).toContain(
      '<wp:extent cx="100" cy="200"/><wp:docPr id="1" name="Picture 1"/><a:graphic>',
    )
    expect(xml).toContain(
      '<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="Picture 1"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>',
    )
  })

  it("copies a drawing's name with replacement patterns to its picture as text", () => {
    const pic = `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="100" cy="200"/><wp:docPr id="1" name="Cost $&apos;A$'B"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`
    expect(text(repairDocx(docx(pic)), 'word/document.xml')).toContain(
      `<pic:cNvPr id="1" name="Cost $&apos;A$'B"/>`,
    )
  })

  it('renumbers duplicate drawing ids across the document parts', () => {
    const d = (id: number) =>
      `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1" cy="1"/><wp:docPr id="${id}" name="P"/><a:graphic/></wp:inline></w:drawing></w:r></w:p>`
    const out = repairDocx(
      docx(d(3) + d(3), { 'word/header1.xml': strToU8(`<w:hdr ${W} ${WP} ${A}>${d(3)}</w:hdr>`) }),
    )
    const ids = [
      ...(text(out, 'word/document.xml') + text(out, 'word/header1.xml')).matchAll(
        /docPr id="(\d+)"/g,
      ),
    ].map((m) => m[1])
    expect(new Set(ids).size).toBe(3)
    expect(ids[0]).toBe('3')
  })

  it('adds a table grid from the cell widths and a paragraph to an empty cell', () => {
    const tbl =
      '<w:tbl><w:tblPr/><w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p/></w:tc><w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr></w:tc></w:tr></w:tbl>'
    const xml = text(repairDocx(docx(tbl)), 'word/document.xml')
    expect(xml).toContain(
      '<w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="3000"/></w:tblGrid><w:tr>',
    )
    expect(xml).toContain('<w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p/></w:tc>')
  })

  it('keeps leading and trailing spaces with xml:space="preserve"', () => {
    const xml = text(repairDocx(docx('<w:p><w:r><w:t> a </w:t></w:r></w:p>')), 'word/document.xml')
    expect(xml).toContain('<w:t xml:space="preserve"> a </w:t>')
  })

  it('works with any prefix the part uses', () => {
    const doc = `<x:document xmlns:x="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><x:body><x:p><x:pPr><x:jc x:val="left"/><x:pStyle x:val="A"/></x:pPr></x:p></x:body></x:document>`
    const out = repairDocx({ ...docx(''), 'word/document.xml': strToU8(doc) })
    expect(text(out, 'word/document.xml')).toContain(
      '<x:pPr><x:pStyle x:val="A"/><x:jc x:val="left"/></x:pPr>',
    )
  })

  it('declares a namespace a new element needs when the part has none for it', () => {
    const doc = `<w:document ${W} ${WP}><w:body><w:p><w:r><w:drawing><wp:inline><wp:extent cx="1" cy="1"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="u"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="x"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`
    const xml = text(
      repairDocx({ ...docx(''), 'word/document.xml': strToU8(doc) }),
      'word/document.xml',
    )
    expect(xml).toContain('<pic:spPr><a:xfrm>')
  })
})

describe('package rules', () => {
  it('adds missing content types and drops an unreferenced dangling relationship', () => {
    const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/gone.png"/><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/a.png"/></Relationships>`
    const parts = docx('<w:p/>', {
      'word/_rels/document.xml.rels': strToU8(rels),
      'word/styles.xml': strToU8(`<w:styles ${W}/>`),
      'word/media/a.png': new Uint8Array(0),
    })
    parts['[Content_Types].xml'] = strToU8(
      CT('<Override PartName="/word/missing.xml" ContentType="application/xml"/>'),
    )
    const out = repairDocx(parts)
    const ct = text(out, '[Content_Types].xml')
    expect(ct).toContain(
      'PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"',
    )
    expect(ct).toContain(
      'PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"',
    )
    expect(ct).toContain('Extension="png" ContentType="image/png"')
    expect(ct).not.toContain('missing.xml')
    const r = text(out, 'word/_rels/document.xml.rels')
    expect(r).not.toContain('gone.png')
    expect(r).toContain(
      'Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/a.png"',
    )
  })

  it('keeps a relationship and an override whose part differs only in letter case', () => {
    const parts = docx('<w:p/>', {
      '_rels/.rels': strToU8(
        ROOT_RELS.replace('Target="word/document.xml"', 'Target="word/Document.xml"'),
      ),
    })
    parts['[Content_Types].xml'] = strToU8(
      CT(DOC_CT.replace('/word/document.xml', '/WORD/document.xml')),
    )
    // neither the relationship nor the override is dropped or added to: nothing changes
    expect(Object.keys(repairDocx(parts))).toEqual([])
  })

  it("keeps a mis-cased part's referenced relationship and a literally escaped target", () => {
    const rel = (id: string, target: string) =>
      `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`
    const parts = docx('', {
      'word/_rels/document.xml.rels': strToU8(
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel('rId6', 'media/gone.png')}${rel('rId7', 'assets/notes%20page.xml')}</Relationships>`,
      ),
      'word/assets/notes%20page.xml': strToU8('<notes/>'),
    })
    // the document is stored as word/Document.xml and refers to rId6
    parts['word/Document.xml'] = strToU8(
      body('<w:p><w:hyperlink r:id="rId6"><w:r><w:t>Hi</w:t></w:r></w:hyperlink></w:p>'),
    )
    delete parts['word/document.xml']
    const out = repairDocx(parts)
    const rels = out['word/_rels/document.xml.rels']
    if (rels) {
      expect(strFromU8(rels)).toContain('Id="rId6"')
      expect(strFromU8(rels)).toContain('Id="rId7"')
    }
  })

  const documentRels = (...relationships: string[]) =>
    strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relationships.join('')}</Relationships>`,
    )
  const relsAfter = (out: Parts, parts: Parts) =>
    strFromU8(out['word/_rels/document.xml.rels'] ?? parts['word/_rels/document.xml.rels']!)

  it('a target spelled with an XML escape names the part stored with that character', () => {
    const parts = docx('<w:p/>', {
      'word/_rels/document.xml.rels': documentRels(
        '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/R&amp;D.png"/>',
      ),
      'word/media/R&D.png': new Uint8Array([137, 80, 78, 71]),
    })
    expect(relsAfter(repairDocx(parts), parts)).toContain('Id="rId6"')
  })

  it('a reference in single quotes keeps its relationship', () => {
    const parts = docx(
      "<w:p><w:hyperlink r:id='rId6'><w:r><w:t>Hi</w:t></w:r></w:hyperlink></w:p>",
      {
        'word/_rels/document.xml.rels': documentRels(
          '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/gone.png"/>',
        ),
      },
    )
    expect(relsAfter(repairDocx(parts), parts)).toContain('Id="rId6"')
  })

  it('a part stored with a literal percent escape gets the override its relationship needs', () => {
    const parts = docx('<w:p/>', {
      'word/_rels/document.xml.rels': documentRels(
        '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header%20odd.xml"/>',
      ),
      'word/header%20odd.xml': strToU8(`<w:hdr ${W}/>`),
    })
    const types = strFromU8(repairDocx(parts)['[Content_Types].xml']!)
    expect(types).toContain(
      '<Override PartName="/word/header%20odd.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>',
    )
  })

  it('an override for a part stored with an ampersand stays well-formed', () => {
    const HEADER = 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml'
    const parts = docx('<w:p/>', {
      '[Content_Types].xml': strToU8(
        CT(`${DOC_CT}<Override PartName="/word/R&amp;D.xml" ContentType="${HEADER}"/>`),
      ),
      'word/_rels/document.xml.rels': documentRels(
        '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="R&amp;D.xml"/>',
      ),
      'word/R&D.xml': strToU8(`<w:hdr ${W}/>`),
    })
    const out = repairDocx(parts)
    const types = strFromU8(out['[Content_Types].xml'] ?? parts['[Content_Types].xml']!)
    expect(types).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;|#)/)
    expect(types.match(/R&amp;D\.xml/g)).toHaveLength(1)
  })

  it('a vendor relationship type never gets an Office content type', () => {
    const parts = docx('<w:p/>', {
      'word/_rels/document.xml.rels': documentRels(
        '<Relationship Id="rId6" Type="https://vendor.example/relationships/styles" Target="../customXml/item1.xml"/>',
      ),
      'customXml/item1.xml': strToU8('<vendor/>'),
    })
    const out = repairDocx(parts)
    const types = strFromU8(out['[Content_Types].xml'] ?? parts['[Content_Types].xml']!)
    expect(types).not.toContain('/customXml/item1.xml')
  })

  it('an id written with a character reference keeps its relationship', () => {
    const parts = docx(
      '<w:p><w:hyperlink r:id="rId&#49;"><w:r><w:t>Hi</w:t></w:r></w:hyperlink></w:p>',
      {
        'word/_rels/document.xml.rels': documentRels(
          '<Relationship Id="rId&#49;" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/gone.png"/>',
        ),
      },
    )
    expect(relsAfter(repairDocx(parts), parts)).toContain('Id="rId&#49;"')
  })

  it("an added override takes the content-types namespace under the Types element's own prefix", () => {
    const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types'
    const parts = docx('<w:p/>', {
      // the root prefixed `x`, the prefix SpreadsheetML usually takes
      '[Content_Types].xml': strToU8(
        CT(DOC_CT)
          .replace(`<Types xmlns="${CT_NS}"`, `<x:Types xmlns:x="${CT_NS}"`)
          .replace('</Types>', '</x:Types>')
          .replaceAll('<Default ', '<x:Default ')
          .replaceAll('<Override ', '<x:Override '),
      ),
      'word/_rels/document.xml.rels': documentRels(
        '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>',
      ),
      'word/header1.xml': strToU8(`<w:hdr ${W}/>`),
    })
    const types = strFromU8(repairDocx(parts)['[Content_Types].xml']!)
    expect(types).toMatch(
      /<x:Override PartName="\/word\/header1\.xml" ContentType="[^"]+header\+xml"\/>/,
    )
    expect(types).not.toContain('spreadsheetml')
  })

  it('a duplicate relationship id the source references is never renumbered', () => {
    const parts = docx(
      '<w:p><w:hyperlink r:id="rId6"><w:r><w:t>Hi</w:t></w:r></w:hyperlink></w:p>',
      {
        'word/_rels/document.xml.rels': documentRels(
          '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://a.example/" TargetMode="External"/>' +
            '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://b.example/" TargetMode="External"/>',
        ),
      },
    )
    const rels = relsAfter(repairDocx(parts), parts)
    expect(rels.match(/Id="rId6"/g)).toHaveLength(2)
  })

  it('repair reads each referenced relationship id once', () => {
    // 20,000 links: a scan of the whole document per id would take minutes
    const count = 20_000
    const ids = Array.from({ length: count }, (_, i) => `rId${i + 10}`)
    const parts = docx(
      ids
        .map((id) => `<w:p><w:hyperlink r:id="${id}"><w:r><w:t>x</w:t></w:r></w:hyperlink></w:p>`)
        .join(''),
      {
        'word/_rels/document.xml.rels': documentRels(
          ids
            .map(
              (id) =>
                `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://a.example/${id}" TargetMode="External"/>`,
            )
            .join('') +
            // a dangling one nothing names is still dropped, one the document names kept
            '<Relationship Id="rIdGone" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/none.png"/>',
        ),
      },
    )
    const started = performance.now()
    const rels = relsAfter(repairDocx(parts), parts)
    // Hang guard: one look per relationship; a document search per relationship takes far longer
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(rels).not.toContain('rIdGone')
    expect(rels.match(/TargetMode="External"/g)).toHaveLength(count)
  })
})

describe('repairPptx and repairXlsx', () => {
  it('keeps the first shape id even when the slide tree shares it', () => {
    const slide = `<p:sld ${P} ${A}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:sp><p:nvSpPr><p:cNvPr id="1" name="A"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:ln/><a:xfrm/></p:spPr></p:sp><p:sp><p:nvSpPr><p:cNvPr id="1" name="B"/></p:nvSpPr></p:sp><p:sp><p:nvSpPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/></p:sp></p:spTree></p:cSld></p:sld>`
    const out = text(
      repairPptx({ 'ppt/slides/slide1.xml': strToU8(slide) }),
      'ppt/slides/slide1.xml',
    )
    expect([...out.matchAll(/cNvPr id="(\d+)"/g)].map((m) => m[1])).toEqual(['1', '1', '2', '3'])
    expect(out).toContain('<p:spPr><a:xfrm/><a:ln/></p:spPr>')
  })

  it("leaves a shape's fallback the id of the shape", () => {
    const pic = (id: number, name: string) =>
      `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:spPr/></p:pic>`
    const slide = `<p:sld ${P} ${A} xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><p:cSld><p:spTree><mc:AlternateContent><mc:Choice Requires="p14">${pic(6, 'Ink')}</mc:Choice><mc:Fallback>${pic(6, 'Ink')}</mc:Fallback></mc:AlternateContent></p:spTree></p:cSld></p:sld>`
    expect(repairPptx({ 'ppt/slides/slide1.xml': strToU8(slide) })).toEqual({})
  })

  it('puts worksheet children in order (default namespace)', () => {
    const sheet = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/><mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells><cols><col min="1" max="1" width="9"/></cols></worksheet>`
    const out = text(
      repairXlsx({ 'xl/worksheets/sheet1.xml': strToU8(sheet) }),
      'xl/worksheets/sheet1.xml',
    )
    expect(out).toContain('<cols><col min="1" max="1" width="9"/></cols><sheetData/><mergeCells')
  })

  it("stores typed formulas in Excel's file form in sheets and defined names", () => {
    const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    const sheet = `<worksheet ${X}><sheetData><row r="1"><c r="A1"><f>ROWS(F2#)&amp;"#"</f><v>1</v></c><c r="B1"><f>_xlfn.LET(avg,C1&gt;0,avg)</f></c><c r="C1"><f>SUM(A1:A3)</f></c></row></sheetData></worksheet>`
    const book = `<workbook ${X}><sheets/><definedNames><definedName name="First">@Sheet1!$A$1:$A$9</definedName><definedName name="Plain">Sheet1!$A$1</definedName></definedNames></workbook>`
    const out = repairXlsx({
      'xl/worksheets/sheet1.xml': strToU8(sheet),
      'xl/workbook.xml': strToU8(book),
    })
    expect(text(out, 'xl/worksheets/sheet1.xml')).toContain(
      '<f>ROWS(_xlfn.ANCHORARRAY(F2))&amp;"#"</f><v>1</v></c><c r="B1"><f>_xlfn.LET(_xlpm.avg,C1&gt;0,_xlpm.avg)</f></c><c r="C1"><f>SUM(A1:A3)</f>',
    )
    expect(text(out, 'xl/workbook.xml')).toContain(
      '<definedName name="First">_xlfn.SINGLE(Sheet1!$A$1:$A$9)</definedName><definedName name="Plain">Sheet1!$A$1</definedName>',
    )
    // already in file form: nothing to change
    expect(repairXlsx({ 'xl/worksheets/sheet1.xml': out['xl/worksheets/sheet1.xml']! })).toEqual({})
  })

  it("cuts a cell's text at 32,767 characters, as Excel does with a repair message", () => {
    const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    const strings = (...items: string[]) => ({
      'xl/sharedStrings.xml': strToU8(`<sst ${X}>${items.join('')}</sst>`),
    })
    const plain = (t: string) => `<si><t>${t}</t></si>`
    const cut = (...items: string[]) => {
      const out = repairXlsx(strings(...items))
      return out['xl/sharedStrings.xml'] && text(out, 'xl/sharedStrings.xml')
    }
    // one character each, however it is written; a phonetic run is no part of the text
    const fits = [
      plain('x'.repeat(32_767)),
      plain(`${'&amp;'.repeat(20_000)}${'_x000D_'.repeat(12_767)}`),
      `<si><t>a</t><rPh sb="0" eb="1"><t>${'p'.repeat(32_767)}</t></rPh></si>`,
    ]
    expect(cut(...fits)).toBeUndefined()
    expect(cut(fits[0]!, plain(`${'&lt;'.repeat(32_766)}😀 more`))).toBe(
      `<sst ${X}>${fits[0]}${plain('&lt;'.repeat(32_766))}</sst>`,
    )
    const runs = `<si><r><t>${'a'.repeat(32_000)}</t></r><r><rPr><b/></rPr><t>${'b'.repeat(900)}</t></r></si>`
    expect(cut(runs)).toContain(`<rPr><b/></rPr><t>${'b'.repeat(767)}</t>`)
    const inline = `<worksheet ${X}><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${'x'.repeat(40_000)}</t></is></c></row></sheetData></worksheet>`
    const sheet = repairXlsx({ 'xl/worksheets/sheet1.xml': strToU8(inline) })
    expect(text(sheet, 'xl/worksheets/sheet1.xml')).toContain(`<is><t>${'x'.repeat(32_767)}</t>`)
  })
})

describe('repairPackage', () => {
  it('a save rebuilds a missing content types manifest from surviving relationships', async () => {
    for (const [kind, main, type] of [
      ['docx', 'word/document.xml', 'wordprocessingml.document'],
      ['xlsx', 'xl/workbook.xml', 'spreadsheetml.sheet'],
      ['pptx', 'ppt/presentation.xml', 'presentationml.presentation'],
    ] as const) {
      const parts = {
        '_rels/.rels': strToU8(ROOT_RELS.replace('word/document.xml', main)),
        [main]: strToU8('<root/>'),
        'media/image.png': new Uint8Array([137, 80, 78, 71]),
      }
      const saved = await repairPackage(zipSync(parts), kind)
      const out = unzipSync(saved)
      const manifest = text(out, '[Content_Types].xml')
      expect(manifest).toContain(
        `PartName="/${main}" ContentType="application/vnd.openxmlformats-officedocument.${type}.main+xml"`,
      )
      expect(manifest).toContain(
        'Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"',
      )
      expect(manifest).toContain('Extension="png" ContentType="image/png"')
      expect(out).toMatchObject(parts)
      expect(await repairPackage(saved, kind)).toBe(saved)
    }
  })

  it('a save writes a missing first relationships part for a main part in its usual place', async () => {
    for (const [kind, main] of [
      ['docx', 'word/document.xml'],
      ['xlsx', 'xl/Workbook.xml'],
      ['pptx', 'ppt/presentation.xml'],
    ] as const) {
      const type = kind === 'docx' ? DOC_CT : ''
      const parts = { '[Content_Types].xml': strToU8(CT(type)), [main]: strToU8('<root/>') }
      const saved = await repairPackage(zipSync(parts), kind)
      const out = unzipSync(saved)
      expect(text(out, '_rels/.rels')).toContain(`/officeDocument" Target="${main}"/>`)
      expect(text(out, '[Content_Types].xml')).toContain(`PartName="/${main}"`)
      expect(await repairPackage(saved, kind)).toBe(saved)
      // without the manifest too: both are written
      const bare = unzipSync(await repairPackage(zipSync({ [main]: strToU8('<root/>') }), kind))
      expect(Object.keys(bare)).toEqual(['[Content_Types].xml', '_rels/.rels', main])
    }
    // back with the document's properties only, as a save that writes those leaves them
    const core = 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core'
    const properties = ROOT_RELS.replace(/Type="[^"]*"/, `Type="${core}-properties"`).replace(
      'word/document.xml',
      'docProps/core.xml',
    )
    const rels = text(
      repairDocx(
        docx('<w:p/>', {
          '_rels/.rels': strToU8(properties),
          'docProps/core.xml': strToU8('<a/>'),
        }),
      ),
      '_rels/.rels',
    )
    expect(rels).toContain('Id="rId1"')
    expect(rels).toMatch(/Id="rId2" Type="[^"]*\/officeDocument" Target="word\/document.xml"/)
    // a relationship whose part is not there names none, and goes
    const stale = ROOT_RELS.replace('word/document.xml', 'word/old.xml')
    const mended = repairDocx(docx('<w:p/>', { '_rels/.rels': strToU8(stale) }))
    expect(text(mended, '_rels/.rels')).toMatch(/\/officeDocument" Target="word\/document.xml"/)
    expect(text(mended, '_rels/.rels')).not.toContain('old.xml')
    // which part is the main one is not guessed
    const other = zipSync({
      '[Content_Types].xml': strToU8(CT()),
      'word/trial.xml': strToU8('<a/>'),
    })
    expect(await repairPackage(other, 'docx')).toBe(other)
  })

  it('returns the same bytes when nothing needs a fix', async () => {
    const bytes = zipSync(docx('<w:p/>'))
    expect(await repairPackage(bytes, 'docx')).toBe(bytes)
  })

  it('rebuilds the zip with the fixed parts and every other part unchanged', async () => {
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    const bytes = zipSync({
      ...docx('<w:p><w:pPr><w:jc w:val="left"/><w:pStyle w:val="A"/></w:pPr></w:p>'),
      'word/media/a.png': png,
    })
    const out = unzipSync(await repairPackage(bytes, 'docx'))
    expect(Object.keys(out)[0]).toBe('[Content_Types].xml')
    expect(out['word/media/a.png']).toEqual(png)
    expect(strFromU8(out['word/document.xml']!)).toContain('<w:pStyle w:val="A"/><w:jc')
  })

  it("a rebuilt package keeps each entry's modification time", async () => {
    const parts = docx('<w:p><w:pPr><w:jc w:val="left"/><w:pStyle w:val="A"/></w:pPr></w:p>')
    const mtime = new Date(2021, 4, 6, 7, 8, 10)
    const bytes = zipSync(
      Object.fromEntries(Object.entries(parts).map(([n, d]) => [n, [d, { mtime }]])),
    )
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2030, 0, 1, 10, 0, 0))
      const first = await repairPackage(bytes, 'docx')
      vi.setSystemTime(new Date(2030, 0, 1, 10, 7, 30))
      const second = await repairPackage(bytes, 'docx')
      expect(first).not.toBe(bytes)
      expect(second).toEqual(first)
      // the local header of the first entry: DOS time at 10, DOS date at 12
      const view = new DataView(first.buffer, first.byteOffset)
      expect(view.getUint16(10, true)).toBe((7 << 11) | (8 << 5) | 5)
      expect(view.getUint16(12, true)).toBe(((2021 - 1980) << 9) | (5 << 5) | 6)
    } finally {
      vi.useRealTimers()
    }
  })

  it('names the format of a file', () => {
    expect(['a.docx', 'a.dotm', 'a.xlsm', 'a.pptx', 'a.ppsx', 'a.pdf'].map(officeKind)).toEqual([
      'docx',
      'docx',
      'xlsx',
      'pptx',
      'pptx',
      null,
    ])
  })
})

it('refuses an over-budget package before repairing an original workbook', async () => {
  const { DEFAULT_ZIP_LIMITS } = await import('@gladoffice/zip-gate')
  const before = DEFAULT_ZIP_LIMITS.maxParts
  Object.assign(DEFAULT_ZIP_LIMITS, { maxParts: 1 })
  try {
    const bytes = zipSync({ 'xl/workbook.xml': strToU8('<workbook/>'), 'a.txt': strToU8('A') })
    await expect(repairPackage(bytes, 'xlsx')).rejects.toThrow(/limit/)
  } finally {
    Object.assign(DEFAULT_ZIP_LIMITS, { maxParts: before })
  }
})
