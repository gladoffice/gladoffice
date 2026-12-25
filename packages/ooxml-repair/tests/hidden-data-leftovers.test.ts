// SPDX-License-Identifier: Apache-2.0
// Nothing a removed category held stays anywhere in the package (docs/spec/office-hidden-data.md,
// Acceptance): each test unzips the result and searches every part.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import {
  inspectHiddenData as inspectItems,
  itemText,
  removeHiddenData,
  type Kind,
} from '../src/hidden-data/index'
import {
  HEAD,
  X,
  XLSX_STYLES,
  hiddenDocx,
  hiddenPptx,
  hiddenXlsx,
  plainPhoto,
  rels,
  types,
  zip,
  type Files,
} from './hidden-fixtures'

/** the findings with their items as the CLI prints them */
const inspectHiddenData = async (bytes: Uint8Array, kind: Kind) =>
  (await inspectItems(bytes, kind)).map((f) => ({ ...f, items: f.items.map(itemText) }))

const O = 'application/vnd.openxmlformats-officedocument.'
const latin = (b: Uint8Array) => {
  let s = ''
  for (const c of b) s += String.fromCharCode(c)
  return s
}
/** the parts whose bytes hold `needle` */
const holding = (bytes: Uint8Array, needle: string) =>
  Object.entries(unzipSync(bytes))
    .filter(([, b]) => latin(b).includes(needle))
    .map(([name]) => name)
const text = (bytes: Uint8Array, name: string) => {
  const part = unzipSync(bytes)[name]
  return part ? strFromU8(part) : undefined
}

/** `bytes` with parts replaced (a string or bytes), changed by a function, or dropped (null) */
function patch(
  bytes: Uint8Array,
  changes: Record<string, string | Uint8Array | ((old: string) => string) | null>,
): Uint8Array {
  const files: Files = { ...unzipSync(bytes) }
  for (const [name, change] of Object.entries(changes)) {
    if (change === null) delete files[name]
    else if (typeof change === 'function')
      files[name] = change(strFromU8(files[name] as Uint8Array))
    else files[name] = change
  }
  return zip(files)
}
const addRels = (more: string) => (old: string) =>
  old.replace('</Relationships>', more + '</Relationships>')
const rel = (id: string, type: string, target: string, external = false) =>
  `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`
const addTypes = (more: string) => (old: string) => old.replace('</Types>', more + '</Types>')

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'
const picture = (id: string) =>
  `<w:drawing><wp:inline><wp:extent cx="190500" cy="190500"/><wp:docPr id="9" name="Picture"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="9" name="p.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`
const embedded = (id: string) =>
  `<w:object><o:OLEObject Type="Embed" ProgID="Excel.Sheet.12" ShapeID="_x0000_i1025" r:id="${id}"/></w:object>`
const DEL = 'w:id="90" w:author="Jane Doe" w:date="2026-01-01T00:00:00Z"'

/** hiddenDocx with `body` as its document and two pictures and an embedded file to point at */
function docxWith(body: string, comments?: string): Uint8Array {
  return patch(hiddenDocx(), {
    'word/document.xml': `${HEAD}<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    'word/_rels/document.xml.rels': addRels(
      rel('rId20', 'image', 'media/secret.jpg') +
        rel('rId21', 'image', 'media/kept.jpg') +
        rel('rId22', 'package', 'embeddings/secret.xlsx'),
    ),
    'word/media/secret.jpg': strToU8('SECRET-PICTURE'),
    'word/media/kept.jpg': plainPhoto(),
    'word/embeddings/secret.xlsx': strToU8('SECRET-EMBEDDED'),
    '[Content_Types].xml': addTypes(
      '<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>',
    ),
    ...(comments ? { 'word/comments.xml': comments } : {}),
  })
}

const withPart = (name: string, inner: string) =>
  patch(docxWith('<w:p/>'), {
    [`word/${name}.xml`]: `${HEAD}<w:${name} ${W}>${inner}</w:${name}>`,
    'word/_rels/document.xml.rels': (old) =>
      old.includes(`/${name}"`) ? old : addRels(rel('rId30', name, `${name}.xml`))(old),
  })

describe('Word', () => {
  it('accepted deletions take their pictures and embedded files with them', async () => {
    const source = docxWith(
      `<w:p><w:del ${DEL}><w:r>${picture('rId20')}</w:r><w:r>${embedded('rId22')}</w:r></w:del><w:r>${picture('rId21')}</w:r></w:p>`,
    )
    const out = await removeHiddenData(source, 'docx', ['revisions'])
    expect(holding(out, 'SECRET-')).toEqual([])
    const relsText = text(out, 'word/_rels/document.xml.rels')!
    expect(relsText).not.toContain('rId20')
    expect(relsText).not.toContain('rId22')
    expect(relsText).toContain('media/kept.jpg')
    expect(Object.keys(unzipSync(out))).toContain('word/media/kept.jpg')
    expect(text(out, '[Content_Types].xml')).not.toContain('secret')
  })

  it('changes of a row exception and of style and numbering definitions are found and accepted', async () => {
    const before = `<w:rPr><w:b/><w:rPrChange ${DEL}><w:rPr/></w:rPrChange></w:rPr>`
    const row = `<w:tblPrEx><w:jc w:val="center"/><w:tblPrExChange ${DEL}><w:tblPrEx/></w:tblPrExChange></w:tblPrEx>`
    const cases = {
      'word/document.xml': docxWith(
        `<w:tbl><w:tblPr/><w:tblGrid/><w:tr>${row}<w:tc><w:p/></w:tc></w:tr></w:tbl><w:p/>`,
      ),
      'word/styles.xml': withPart(
        'styles',
        `<w:style w:type="paragraph" w:styleId="Mine"><w:name w:val="Mine"/>${before}</w:style>`,
      ),
      'word/numbering.xml': withPart(
        'numbering',
        `<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0">${before}</w:lvl></w:abstractNum>`,
      ),
    }
    for (const [name, source] of Object.entries(cases)) {
      const found = (await inspectHiddenData(source, 'docx')).map((f) => f.category)
      expect(found, name).toContain('revisions')
      const xml = text(await removeHiddenData(source, 'docx', ['revisions']), name)!
      expect(xml, name).not.toContain('Change')
      expect(xml, name).toMatch(/<w:b\/>|<w:jc w:val="center"\/>/)
    }
  })

  it('hidden runs take their pictures with them', async () => {
    const source = docxWith(
      `<w:p><w:r><w:t>Shown</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr>${picture('rId20')}</w:r></w:p>`,
    )
    const out = await removeHiddenData(source, 'docx', ['hidden-text'])
    expect(holding(out, 'SECRET-PICTURE')).toEqual([])
    expect(text(out, 'word/document.xml')).toContain('Shown')
  })

  it('hidden text is deleted, not unhidden, and an emptied paragraph whose mark is hidden joins the next', async () => {
    const hidden = '<w:rPr><w:vanish/></w:rPr>'
    const source = docxWith(
      `<w:p><w:r><w:t xml:space="preserve">Shown </w:t></w:r><w:r>${hidden}<w:t>Salary 90000</w:t></w:r></w:p>` +
        `<w:p><w:pPr>${hidden}</w:pPr><w:r>${hidden}<w:t>Whole hidden paragraph</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Next</w:t></w:r></w:p>` +
        `<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr><w:r>${hidden}<w:t>Visible mark</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Last</w:t></w:r></w:p>`,
    )
    const out = await removeHiddenData(source, 'docx', ['hidden-text'])
    expect(holding(out, 'Salary 90000')).toEqual([])
    expect(holding(out, 'Whole hidden paragraph')).toEqual([])
    expect(holding(out, 'Visible mark')).toEqual([])
    const doc = text(out, 'word/document.xml')!
    expect(doc).not.toContain('<w:vanish/>')
    const paragraphs = doc.match(/<w:p>.*?<\/w:p>/g)!
    // the emptied paragraph with a hidden mark is gone; the one whose mark shows stays empty
    expect(paragraphs).toHaveLength(4)
    expect(paragraphs[0]).toContain('Shown ')
    expect(paragraphs[1]).toContain('Next')
    expect(paragraphs[2]).toBe('<w:p><w:pPr><w:rPr><w:b/></w:rPr></w:pPr></w:p>')
    expect(paragraphs[3]).toContain('Last')
  })

  it('accepting revisions keeps moves-to, drops moves-from and deleted rows', async () => {
    const mark = (id: number) => `w:id="${id}" w:author="Jane Doe" w:date="2026-01-01T00:00:00Z"`
    const cell = (t: string) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`
    const source = docxWith(
      `<w:p><w:r><w:t xml:space="preserve">Before </w:t></w:r><w:moveFromRangeStart w:name="move1" ${mark(50)}/><w:moveFrom ${mark(51)}><w:r><w:t>Clause 7</w:t></w:r></w:moveFrom><w:moveFromRangeEnd w:id="50"/></w:p>` +
        `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>` +
        `<w:tr>${cell('Kept row')}</w:tr>` +
        `<w:tr><w:trPr><w:del ${mark(52)}/></w:trPr>${cell('Fee 5000')}</w:tr>` +
        `<w:tr><w:trPr><w:ins ${mark(53)}/></w:trPr>${cell('Added row')}</w:tr></w:tbl>` +
        `<w:p><w:moveToRangeStart w:name="move1" ${mark(54)}/><w:moveTo ${mark(55)}><w:r><w:t>Clause 7</w:t></w:r></w:moveTo><w:moveToRangeEnd w:id="54"/><w:r><w:t xml:space="preserve"> after</w:t></w:r></w:p>`,
    )
    const out = await removeHiddenData(source, 'docx', ['revisions'])
    const doc = text(out, 'word/document.xml')!
    expect(doc).not.toMatch(/<w:(ins|del|moveFrom|moveTo)\b/)
    expect(doc).not.toMatch(/Range(Start|End)/)
    // the moved clause is at its destination, once
    expect(doc.match(/Clause 7/g)).toHaveLength(1)
    expect(doc).toMatch(/<w:t>Clause 7<\/w:t><\/w:r><w:r><w:t xml:space="preserve"> after/)
    expect(doc).toContain('<w:t xml:space="preserve">Before </w:t></w:r></w:p>')
    expect(holding(out, 'Fee 5000')).toEqual([])
    expect(doc.match(/<w:tr>/g)).toHaveLength(2)
    expect(doc).toContain('Kept row')
    expect(doc).toContain('Added row')
  })

  it('a footnote whose reference was deleted or hidden goes with it', async () => {
    const note = (id: string, body: string, type = '') =>
      `<w:footnote${type} w:id="${id}"><w:p><w:r><w:t>${body}</w:t></w:r></w:p></w:footnote>`
    const ref = (id: string) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`
    const notes = (old: Uint8Array) =>
      patch(old, {
        'word/footnotes.xml': `${HEAD}<w:footnotes ${W}>${note('-1', '', ' w:type="separator"')}${note('1', 'SECRET-DELETED-NOTE')}${note('2', 'Kept note')}${note('3', 'SECRET-HIDDEN-NOTE')}</w:footnotes>`,
        'word/_rels/document.xml.rels': addRels(rel('rId30', 'footnotes', 'footnotes.xml')),
        '[Content_Types].xml': addTypes(
          '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>',
        ),
      })
    const source = notes(
      docxWith(
        `<w:p><w:del ${DEL}>${ref('1').replace('<w:r>', '<w:r><w:delText>x</w:delText>')}</w:del>${ref('2')}</w:p>` +
          `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:footnoteReference w:id="3"/></w:r><w:r><w:t>Seen</w:t></w:r></w:p>`,
      ),
    )
    const out = await removeHiddenData(source, 'docx', ['revisions', 'hidden-text'])
    expect(holding(out, 'SECRET-')).toEqual([])
    const kept = text(out, 'word/footnotes.xml')!
    expect(kept).toContain('Kept note')
    expect(kept).toContain('w:type="separator"')
  })

  it('breaking external links keeps a linked picture with its embedded copy', async () => {
    const source = hiddenDocx()
    const out = await removeHiddenData(source, 'docx', ['external-links'])
    const doc = text(out, 'word/document.xml')!
    expect(doc).toContain('<a:blip r:embed="rId10"/>')
    expect(doc).toContain('<w:drawing>')
    const relsText = text(out, 'word/_rels/document.xml.rels')!
    expect(relsText).toContain('Id="rId10"')
    expect(relsText).toContain('Target="media/photo.jpg"')
    expect(relsText).not.toContain('rId11')
    expect(holding(out, 'file:///C:/Users/jane/Pictures')).toEqual([])
    const photo = unzipSync(out)['word/media/photo.jpg']!
    expect([...photo]).toEqual([...unzipSync(source)['word/media/photo.jpg']!])
  })

  it('a fully hidden field and hidden text in comments go', async () => {
    const hidden = '<w:rPr><w:vanish/></w:rPr>'
    const source = docxWith(
      `<w:p><w:r><w:t xml:space="preserve">Index </w:t></w:r>` +
        `<w:r>${hidden}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${hidden}<w:instrText xml:space="preserve"> XE "Confidential client" </w:instrText></w:r><w:r>${hidden}<w:fldChar w:fldCharType="end"/></w:r>` +
        `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r>${hidden}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`,
      `${HEAD}<w:comments ${W}><w:comment w:id="0" w:author="Jane Doe" w:initials="JD"><w:p><w:r><w:t xml:space="preserve">Seen </w:t></w:r><w:r>${hidden}<w:t>hidden in a comment</w:t></w:r></w:p></w:comment></w:comments>`,
    )
    const found = (await inspectHiddenData(source, 'docx')).find(
      (f) => f.category === 'hidden-text',
    )
    expect(found?.items).toEqual(expect.arrayContaining(['hidden in a comment']))
    const out = await removeHiddenData(source, 'docx', ['hidden-text'])
    expect(holding(out, 'Confidential client')).toEqual([])
    expect(holding(out, 'hidden in a comment')).toEqual([])
    // a field only partly hidden keeps every run: removing its code would break it
    const doc = text(out, 'word/document.xml')!
    expect(doc).toContain(' PAGE ')
    expect(doc).toContain('w:fldCharType="separate"')
    expect(text(out, 'word/comments.xml')).toContain('Seen ')
    expect((await inspectHiddenData(out, 'docx')).map((f) => f.category)).not.toContain(
      'hidden-text',
    )
  })

  it('a simple field and a hyperlink whose runs are all hidden go whole', async () => {
    const hidden = '<w:rPr><w:vanish/></w:rPr>'
    const source = patch(
      docxWith(
        `<w:p><w:r><w:t>Shown</w:t></w:r><w:fldSimple w:instr=" XE &quot;Secret index&quot; "><w:r>${hidden}<w:t>x</w:t></w:r></w:fldSimple>` +
          `<w:hyperlink r:id="rId31"><w:r>${hidden}<w:t>mail</w:t></w:r></w:hyperlink></w:p>`,
      ),
      {
        'word/_rels/document.xml.rels': addRels(
          rel('rId31', 'hyperlink', 'mailto:secret@acme.example', true),
        ),
      },
    )
    const out = await removeHiddenData(source, 'docx', ['hidden-text'])
    expect(holding(out, 'Secret index')).toEqual([])
    expect(holding(out, 'secret@acme.example')).toEqual([])
    expect(text(out, 'word/document.xml')).toContain('Shown')
  })

  it('an accepted deletion takes its SmartArt drawing with it, a kept one keeps it', async () => {
    const diagram = (n: number) =>
      `<w:drawing><wp:inline><wp:extent cx="1" cy="1"/><wp:docPr id="${n}" name="Diagram"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rId4${n}" r:lo="rId5${n}" r:qs="rId6${n}" r:cs="rId7${n}"/></a:graphicData></a:graphic></wp:inline></w:drawing>`
    const parts = (n: number, secret: string) => ({
      [`word/diagrams/data${n}.xml`]: `${HEAD}<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"><dgm:ptLst/><dgm:extLst><a:ext xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" uri="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:dataModelExt relId="rId8${n}"/></a:ext></dgm:extLst></dgm:dataModel>`,
      [`word/diagrams/drawing${n}.xml`]: `${HEAD}<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:spTree>${secret}</dsp:spTree></dsp:drawing>`,
      [`word/diagrams/layout${n}.xml`]: `${HEAD}<layoutDef/>`,
      [`word/diagrams/quickStyle${n}.xml`]: `${HEAD}<styleDef/>`,
      [`word/diagrams/colors${n}.xml`]: `${HEAD}<colorsDef/>`,
    })
    const rels = (n: number) =>
      rel(`rId4${n}`, 'diagramData', `diagrams/data${n}.xml`) +
      rel(`rId5${n}`, 'diagramLayout', `diagrams/layout${n}.xml`) +
      rel(`rId6${n}`, 'diagramQuickStyle', `diagrams/quickStyle${n}.xml`) +
      rel(`rId7${n}`, 'diagramColors', `diagrams/colors${n}.xml`) +
      `<Relationship Id="rId8${n}" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="diagrams/drawing${n}.xml"/>`
    const source = patch(
      docxWith(`<w:p><w:del ${DEL}><w:r>${diagram(1)}</w:r></w:del><w:r>${diagram(2)}</w:r></w:p>`),
      {
        ...parts(1, 'SECRET-ORG-CHART'),
        ...parts(2, 'KEPT-ORG-CHART'),
        'word/_rels/document.xml.rels': addRels(rels(1) + rels(2)),
      },
    )
    const out = await removeHiddenData(source, 'docx', ['revisions'])
    expect(holding(out, 'SECRET-ORG-CHART')).toEqual([])
    expect(holding(out, 'KEPT-ORG-CHART')).toEqual(['word/diagrams/drawing2.xml'])
    expect(text(out, 'word/_rels/document.xml.rels')).toContain('diagrams/drawing2.xml')
  })
})

const WS = `${O}spreadsheetml.worksheet+xml`
interface SheetSpec {
  name: string
  state?: string
  xml: string
  rels?: [id: string, type: string, target: string, external?: boolean][]
}

/** A workbook of `sheets`, with `extra` parts and workbook relationships */
function xlsx(
  sheets: SheetSpec[],
  extra: Files = {},
  bookRels: [string, string, string][] = [],
  bookTail = '',
): Uint8Array {
  const files: Files = {
    '[Content_Types].xml': types({
      'xl/workbook.xml': `${O}spreadsheetml.sheet.main+xml`,
      'xl/styles.xml': `${O}spreadsheetml.styles+xml`,
      ...Object.fromEntries(sheets.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, WS])),
      ...(extra['xl/charts/chart1.xml']
        ? { 'xl/charts/chart1.xml': `${O}drawingml.chart+xml` }
        : {}),
      ...(extra['xl/drawings/drawing1.xml']
        ? { 'xl/drawings/drawing1.xml': `${O}drawing+xml` }
        : {}),
      ...(extra['xl/persons/person.xml']
        ? { 'xl/persons/person.xml': 'application/vnd.ms-excel.person+xml' }
        : {}),
      ...(extra['xl/threadedComments/threadedComment1.xml']
        ? {
            'xl/threadedComments/threadedComment1.xml':
              'application/vnd.ms-excel.threadedcomments+xml',
          }
        : {}),
      ...(extra['xl/externalLinks/externalLink1.xml']
        ? { 'xl/externalLinks/externalLink1.xml': `${O}spreadsheetml.externalLink+xml` }
        : {}),
      ...(extra['xl/tables/table1.xml']
        ? { 'xl/tables/table1.xml': `${O}spreadsheetml.table+xml` }
        : {}),
    }),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `${HEAD}<workbook ${X}><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets
      .map(
        (s, i) =>
          `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ''} r:id="rId${i + 1}"/>`,
      )
      .join('')}</sheets>${bookTail}<calcPr calcId="191029"/></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([
      ...sheets.map((_, i): [string, string, string] => [
        `rId${i + 1}`,
        'worksheet',
        `worksheets/sheet${i + 1}.xml`,
      ]),
      ['rId50', 'styles', 'styles.xml'],
      ...bookRels,
    ]),
    'xl/styles.xml': XLSX_STYLES,
    ...extra,
  }
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = `${HEAD}<worksheet ${X}>${s.xml}</worksheet>`
    if (s.rels) files[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`] = rels(s.rels)
  })
  return zip(files)
}
const rows = (...cells: string[]) =>
  `<sheetData>${cells.map((c, i) => `<row r="${i + 1}">${c}</row>`).join('')}</sheetData>`

const CHART = `${HEAD}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Hidden!$A$1</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="1"/><c:pt idx="0"><c:v>123456</c:v></c:pt></c:numCache></c:numRef></c:val><c:extLst><c:ext uri="{02D57815-91ED-43cb-92C2-25804820EDAC}" xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart"><c15:datalabelsRange><c15:f>Hidden!$B$1</c15:f><c15:dlblRangeCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Label 123456</c:v></c:pt></c15:dlblRangeCache></c15:datalabelsRange></c:ext></c:extLst></c:ser><c:ser><c:idx val="1"/><c:order val="1"/><c:tx><c:strRef><c:f>Visible!$D$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Pay 123456</c:v></c:pt></c:strCache></c:strRef></c:tx><c:val><c:numRef><c:f>Visible!$B$2</c:f><c:numCache><c:ptCount val="1"/><c:pt idx="0"><c:v>246912</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`
const DRAWING = `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><xdr:absoluteAnchor><xdr:pos x="0" y="0"/><xdr:ext cx="914400" cy="914400"/><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:absoluteAnchor></xdr:wsDr>`

describe('Excel', () => {
  it('removed hidden sheets leave no value in formula or chart caches', async () => {
    const source = xlsx(
      [
        {
          name: 'Visible',
          xml:
            rows(
              '<c r="B1"><f>Hidden!A1</f><v>123456</v></c><c r="C1" t="str"><f>INDIRECT("Hidden!A1")&amp;""</f><v>123456</v></c><c r="D1" t="str"><f>"Pay "&amp;B1</f><v>Pay 123456</v></c>',
              '<c r="B2"><f>B1*2</f><v>246912</v></c><c r="E2"><f t="array" ref="E2:E3">Hidden!A1:A2</f><v>123456</v></c>',
              '<c r="E3"><v>654321</v></c>',
            ) + '<drawing r:id="rId1"/>',
          rels: [['rId1', 'drawing', '../drawings/drawing1.xml']],
        },
        {
          name: 'Hidden',
          state: 'hidden',
          xml: rows('<c r="A1"><v>123456</v></c>', '<c r="A2"><v>654321</v></c>'),
        },
      ],
      {
        'xl/drawings/drawing1.xml': DRAWING,
        'xl/drawings/_rels/drawing1.xml.rels': rels([['rId1', 'chart', '../charts/chart1.xml']]),
        'xl/charts/chart1.xml': CHART,
      },
    )
    const out = await removeHiddenData(source, 'xlsx', ['hidden-sheets'])
    expect(holding(out, '123456')).toEqual([])
    expect(holding(out, '246912')).toEqual([])
    // the array formula's other cells hold its results without a formula of their own
    expect(holding(out, '654321')).toEqual([])
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="B1"><f>#REF!</f></c>')
    expect(sheet).toContain('<c r="B2"><f>B1*2</f></c>')
    expect(text(out, 'xl/workbook.xml')).toMatch(/<calcPr [^>]*fullCalcOnLoad="1"/)
    const chart = text(out, 'xl/charts/chart1.xml')!
    expect(chart).toContain('<c:f>#REF!</c:f>')
    expect(chart).not.toMatch(/numCache|strCache|dlblRangeCache/)
  })

  it('a linked value stays when hidden sheets and links go together', async () => {
    const out = await removeHiddenData(hiddenXlsx(), 'xlsx', ['hidden-sheets', 'external-links'])
    expect(text(out, 'xl/worksheets/sheet1.xml')).toContain('<c r="C1"><v>7</v></c>')
  })

  it('cleared hidden cells leave no value in formula or chart caches', async () => {
    const source = xlsx([
      {
        name: 'Pay',
        xml: rows(
          '<c r="A1"><v>1</v></c><c r="B1"><f>SUM(A1:A2)</f><v>999999</v></c>',
          '<c r="A2"><v>999998</v></c>',
        ).replace('<row r="2">', '<row r="2" hidden="1">'),
      },
    ])
    const out = await removeHiddenData(source, 'xlsx', ['hidden-rows-columns'])
    expect(holding(out, '99999')).toEqual([])
    expect(text(out, 'xl/worksheets/sheet1.xml')).toContain('<c r="B1"><f>SUM(A1:A2)</f></c>')
  })

  it('3-D references naming a removed sheet become #REF!', async () => {
    const source = xlsx([
      { name: 'Jan', state: 'hidden', xml: rows('<c r="A1"><v>1</v></c>') },
      {
        name: 'Feb',
        xml: rows(
          '<c r="A1"><f>SUM(Jan:Feb!A1)</f></c><c r="B1"><f>SUM(Feb:Mar!A1)</f></c><c r="C1"><f>SUM(\'Feb:Mar\'!A1:B2)</f></c><c r="D1"><f>SUM(Feb:Apr!A1)</f></c>',
        ),
      },
      { name: 'Mar', state: 'veryHidden', xml: rows('<c r="A1"><v>3</v></c>') },
      { name: 'Apr', xml: rows('<c r="A1"><v>4</v></c>') },
    ])
    const out = await removeHiddenData(source, 'xlsx', ['hidden-sheets'])
    const sheet = text(out, 'xl/worksheets/sheet2.xml')!
    expect(sheet).toContain('<f>SUM(#REF!)</f>')
    expect(sheet).not.toMatch(/Jan|Mar/)
    expect(sheet).toContain('<f>SUM(Feb:Apr!A1)</f>')
  })

  it("a removed sheet's local name becomes #REF! whole", async () => {
    const source = xlsx([
      { name: 'Hidden', state: 'hidden', xml: rows('<c r="A1"><v>1</v></c>') },
      { name: 'Report', xml: rows('<c r="A1"><f>Hidden!FY2025_Total*2+Hidden!Q1_Sales</f></c>') },
    ])
    const out = await removeHiddenData(source, 'xlsx', ['hidden-sheets'])
    expect(text(out, 'xl/worksheets/sheet2.xml')).toContain('<f>#REF!*2+#REF!</f>')
  })

  it('cleared hidden cells lose their hyperlinks', async () => {
    const source = xlsx([
      {
        name: 'People',
        xml:
          '<cols><col min="4" max="4" width="0" hidden="1" customWidth="1"/></cols>' +
          rows(
            '<c r="A1" t="inlineStr"><is><t>Site</t></is></c><c r="D1" t="inlineStr"><is><t>jane</t></is></c>',
          ) +
          '<hyperlinks><hyperlink ref="A1" r:id="rId1"/><hyperlink ref="D1" r:id="rId2"/></hyperlinks>',
        rels: [
          ['rId1', 'hyperlink', 'https://example.com/', true],
          ['rId2', 'hyperlink', 'mailto:jane@acme.example', true],
        ],
      },
    ])
    const out = await removeHiddenData(source, 'xlsx', ['hidden-rows-columns'])
    expect(holding(out, 'jane@acme.example')).toEqual([])
    expect(text(out, 'xl/worksheets/sheet1.xml')).toContain('<hyperlink ref="A1" r:id="rId1"/>')
    expect(text(out, 'xl/worksheets/_rels/sheet1.xml.rels')).toContain('https://example.com/')
  })

  it('a shared formula whose first cell is cleared is written out in the cells that remain', async () => {
    const source = xlsx([
      {
        name: 'Data',
        xml:
          '<sheetData><row r="1" hidden="1"><c r="A1"><f t="shared" ref="A1:A3" si="0">B1*2</f><v>2</v></c><c r="B1"><v>1</v></c></row>' +
          '<row r="2"><c r="A2"><f t="shared" si="0"/><v>4</v></c><c r="B2"><v>2</v></c></row>' +
          '<row r="3"><c r="A3"><f t="shared" si="0"/><v>6</v></c><c r="B3"><v>3</v></c></row></sheetData>',
      },
    ])
    const out = await removeHiddenData(source, 'xlsx', ['hidden-rows-columns'])
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="A1"/>')
    expect(sheet).toContain('<c r="A2"><f>B2*2</f></c>')
    expect(sheet).toContain('<c r="A3"><f>B3*2</f></c>')
  })

  it("a hidden table column's header is renamed everywhere it was written", async () => {
    const head = (ref: string, text: string) =>
      `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`
    const source = xlsx(
      [
        {
          name: 'Pay',
          xml:
            '<cols><col min="4" max="5" width="0" hidden="1" customWidth="1"/></cols>' +
            rows(
              head('A1', 'Name') +
                head('B1', 'Column4') +
                head('C1', 'Total') +
                head('D1', 'Salary') +
                head('E1', 'Bonus [%]') +
                '<c r="F1"><f>SUM(Staff[Salary],Staff[Bonus \'[%\']])</f><v>330</v></c>',
              head('A2', 'Ann') +
                '<c r="C2"><f>Staff[[#This Row],[Salary]]*2</f><v>200</v></c><c r="D2"><v>100</v></c><c r="E2"><v>10</v></c>',
            ) +
            '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
          rels: [['rId1', 'table', '../tables/table1.xml']],
        },
      ],
      {
        'xl/tables/table1.xml': `${HEAD}<table ${X} id="1" name="Staff" displayName="Staff" ref="A1:E2" totalsRowShown="0"><autoFilter ref="A1:E2"/><tableColumns count="5"><tableColumn id="1" name="Name"/><tableColumn id="2" name="Column4"/><tableColumn id="3" name="Total"><calculatedColumnFormula>Staff[[#This Row],[Salary]]*2</calculatedColumnFormula></tableColumn><tableColumn id="4" name="Salary" totalsRowLabel="Salary total"/><tableColumn id="5" name="Bonus [%]"><calculatedColumnFormula>Staff[[#This Row],[Salary]]/10</calculatedColumnFormula></tableColumn></tableColumns><tableStyleInfo name="TableStyleMedium2"/></table>`,
      },
      [],
      '<definedNames><definedName name="Payroll">SUM(Staff[[#Data],[Salary]:[Bonus \'[%\']]])</definedName></definedNames>',
    )
    const out = await removeHiddenData(source, 'xlsx', ['hidden-rows-columns'])
    expect(holding(out, 'Salary')).toEqual([])
    expect(holding(out, 'Bonus')).toEqual([])
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    // Column4 is taken by a visible column: the next free name
    expect(sheet).toContain(head('D1', 'Column4 2'))
    expect(sheet).toContain(head('E1', 'Column5'))
    expect(sheet).toContain('<f>SUM(Staff[Column4 2],Staff[Column5])</f>')
    expect(sheet).toContain('<f>Staff[[#This Row],[Column4 2]]*2</f>')
    const table = text(out, 'xl/tables/table1.xml')!
    expect(table).toContain('<tableColumn id="4" name="Column4 2"/>')
    expect(table).toContain('<tableColumn id="5" name="Column5"></tableColumn>')
    expect(table).toContain(
      '<calculatedColumnFormula>Staff[[#This Row],[Column4 2]]*2</calculatedColumnFormula>',
    )
    expect(text(out, 'xl/workbook.xml')).toContain(
      '<definedName name="Payroll">SUM(Staff[[#Data],[Column4 2]:[Column5]])</definedName>',
    )
  })

  it('a table reference is no external link', async () => {
    const source = xlsx(
      [
        {
          name: 'Budget',
          xml: rows(
            '<c r="A1"><f>SUM(Budget[2025])</f><v>10</v></c><c r="B1"><f>SUM(Budget[[#This Row],[2025]])</f><v>3</v></c><c r="C1"><f>[1]Rates!A1</f><v>7</v></c><c r="D1"><f>\'[1]Rates (USD)\'!A1</f><v>8</v></c><c r="E1"><f>[2025]+Budget!A1</f><v>9</v></c>',
          ),
        },
      ],
      {
        'xl/externalLinks/externalLink1.xml': `${HEAD}<externalLink ${X}><externalBook r:id="rId1"><sheetNames><sheetName val="Rates"/></sheetNames></externalBook></externalLink>`,
        'xl/externalLinks/_rels/externalLink1.xml.rels': rels([
          ['rId1', 'externalLinkPath', 'file:///C:/rates.xlsx', true],
        ]),
      },
      [['rId60', 'externalLink', 'externalLinks/externalLink1.xml']],
      '<externalReferences><externalReference r:id="rId60"/></externalReferences><definedNames><definedName name="Year">Budget[2025]</definedName></definedNames>',
    )
    const out = await removeHiddenData(source, 'xlsx', ['external-links'])
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<f>SUM(Budget[2025])</f>')
    expect(sheet).toContain('<f>SUM(Budget[[#This Row],[2025]])</f>')
    expect(sheet).toContain('<c r="C1"><v>7</v></c>')
    expect(sheet).toContain('<c r="D1"><v>8</v></c>')
    expect(sheet).toContain('<f>[2025]+Budget!A1</f>')
    expect(text(out, 'xl/workbook.xml')).toContain(
      '<definedName name="Year">Budget[2025]</definedName>',
    )
    expect(holding(out, 'rates.xlsx')).toEqual([])
  })

  it('removing the last commented sheet removes its people', async () => {
    const source = xlsx(
      [
        { name: 'Open', xml: rows('<c r="A1"><v>1</v></c>') },
        {
          name: 'Private',
          state: 'hidden',
          xml: rows('<c r="A1"><v>2</v></c>'),
          rels: [
            [
              'rId1',
              'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment',
              '../threadedComments/threadedComment1.xml',
            ],
          ],
        },
      ],
      {
        'xl/threadedComments/threadedComment1.xml': `${HEAD}<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="A1" dT="2026-01-01T00:00:00.00" personId="{A}" id="{B}"><text>Why?</text></threadedComment></ThreadedComments>`,
        'xl/persons/person.xml': `${HEAD}<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="Reviewer Rex" id="{A}" userId="rex@acme.example" providerId="AD"/></personList>`,
      },
      [
        [
          'rId61',
          'http://schemas.microsoft.com/office/2017/10/relationships/person',
          'persons/person.xml',
        ],
      ],
    )
    const out = await removeHiddenData(source, 'xlsx', ['hidden-sheets'])
    expect(holding(out, 'Reviewer Rex')).toEqual([])
    expect(holding(out, 'rex@acme.example')).toEqual([])
    // with another reviewer's comment left, only Rex goes from the list
    const shared = patch(source, {
      'xl/worksheets/_rels/sheet1.xml.rels': rels([
        [
          'rId1',
          'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment',
          '../threadedComments/threadedComment2.xml',
        ],
      ]),
      'xl/threadedComments/threadedComment2.xml': `${HEAD}<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="A1" dT="2026-01-01T00:00:00.00" personId="{C}" id="{D}"><text>Fine</text></threadedComment></ThreadedComments>`,
      'xl/persons/person.xml': (old) =>
        old.replace(
          '</personList>',
          '<person displayName="Bob Kept" id="{C}" userId="bob@acme.example" providerId="AD"/></personList>',
        ),
      '[Content_Types].xml': addTypes(
        '<Override PartName="/xl/threadedComments/threadedComment2.xml" ContentType="application/vnd.ms-excel.threadedcomments+xml"/>',
      ),
    })
    const both = await removeHiddenData(shared, 'xlsx', ['hidden-sheets'])
    expect(holding(both, 'Reviewer Rex')).toEqual([])
    expect(holding(both, 'Bob Kept')).toEqual(['xl/persons/person.xml'])
    // a person list left behind on its own is still found, so it can be removed
    const orphan = patch(source, {
      'xl/worksheets/_rels/sheet2.xml.rels': null,
      'xl/threadedComments/threadedComment1.xml': null,
    })
    const found = (await inspectHiddenData(orphan, 'xlsx')).find((f) => f.category === 'comments')
    expect(found?.items).toEqual(['person: Reviewer Rex'])
    expect(holding(await removeHiddenData(orphan, 'xlsx', ['comments']), 'Reviewer Rex')).toEqual(
      [],
    )
  })
})

describe('PowerPoint', () => {
  it('removing the last commented slide removes its authors', async () => {
    // the only comments are on hidden slide 2
    const source = patch(hiddenPptx(), {
      'ppt/slides/_rels/slide1.xml.rels': (old) =>
        old.replace(/<Relationship Id="rId3"[^>]*\/>/, ''),
      'ppt/slides/_rels/slide3.xml.rels': (old) =>
        old.replace(/<Relationship Id="rId3"[^>]*\/>/, ''),
      'ppt/slides/slide3.xml': (old) => old.replace(/<p:extLst>.*<\/p:extLst>/, ''),
      'ppt/slides/_rels/slide2.xml.rels': addRels(
        rel('rId9', 'comments', '../comments/comment1.xml'),
      ),
      'ppt/comments/modernComment_102_1.xml': null,
    })
    const out = await removeHiddenData(source, 'pptx', ['hidden-slides'])
    // the properties and the photo's XMP name her too: other categories
    expect(holding(out, 'Jane Doe').filter((n) => !/^(docProps|ppt\/media)\//.test(n))).toEqual([])
    expect((await inspectHiddenData(out, 'pptx')).map((f) => f.category)).not.toContain('comments')
  })

  it('removing a hidden slide removes only the authors no comment names any more', async () => {
    // Alice (id 1) commented only on hidden slide 2; Jane keeps her comments on slides 1 and 3
    const source = patch(hiddenPptx(), {
      'ppt/commentAuthors.xml': (old) =>
        old.replace(
          '</p:cmAuthorLst>',
          '<p:cmAuthor id="1" name="Alice Gone" initials="AG" lastIdx="1" clrIdx="1"/></p:cmAuthorLst>',
        ),
      'ppt/comments/comment2.xml': `${HEAD}<p:cmLst xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cm authorId="1" dt="2026-01-01T00:00:00.000" idx="1"><p:pos x="1" y="1"/><p:text>Private</p:text></p:cm></p:cmLst>`,
      'ppt/slides/_rels/slide2.xml.rels': addRels(
        rel('rId9', 'comments', '../comments/comment2.xml'),
      ),
      '[Content_Types].xml': addTypes(
        `<Override PartName="/ppt/comments/comment2.xml" ContentType="${O}presentationml.comments+xml"/>`,
      ),
    })
    const out = await removeHiddenData(source, 'pptx', ['hidden-slides'])
    expect(holding(out, 'Alice Gone')).toEqual([])
    expect(text(out, 'ppt/commentAuthors.xml')).toContain('name="Jane Doe"')
  })

  it('image-only speaker notes are found', async () => {
    // a shape filled with the picture: no text, no picture element
    const pic = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Shot"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:blipFill><a:blip r:embed="rId9"/></a:blipFill></p:spPr></p:sp>`
    const source = patch(hiddenPptx(), {
      'ppt/notesSlides/notesSlide1.xml': (old) => old.replace(/<p:sp>.*<\/p:sp>/, pic),
      'ppt/notesSlides/_rels/notesSlide1.xml.rels': addRels(
        rel('rId9', 'image', '../media/shot.jpg'),
      ),
      'ppt/media/shot.jpg': strToU8('SECRET-SCREENSHOT'),
    })
    const found = (await inspectHiddenData(source, 'pptx')).find((f) => f.category === 'notes')
    expect(found?.items).toContain('slide 1: (picture)')
    const out = await removeHiddenData(source, 'pptx', ['notes'])
    expect(holding(out, 'SECRET-SCREENSHOT')).toEqual([])
  })
})

describe('every kind', () => {
  it('the package thumbnail goes with any removal', async () => {
    const source = patch(hiddenDocx(), {
      '_rels/.rels': addRels(
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/>',
      ),
      'docProps/thumbnail.jpeg': strToU8('SECRET-THUMBNAIL'),
      '[Content_Types].xml': addTypes('<Default Extension="jpeg" ContentType="image/jpeg"/>'),
    })
    const out = await removeHiddenData(source, 'docx', ['properties'])
    expect(holding(out, 'SECRET-THUMBNAIL')).toEqual([])
    expect(text(out, '_rels/.rels')).not.toContain('thumbnail')
  })

  it('PNG metadata chunks are cut', async () => {
    const png = pngWith(['tEXt', 'Author\0Jane Doe'], ['eXIf', 'MM\0*GPS'], ['tIME', '1234567'])
    const source = patch(hiddenDocx(), {
      'word/media/shot.png': png,
      'word/_rels/document.xml.rels': addRels(rel('rId30', 'image', 'media/shot.png')),
      '[Content_Types].xml': addTypes('<Default Extension="png" ContentType="image/png"/>'),
    })
    const found = (await inspectHiddenData(source, 'docx')).find(
      (f) => f.category === 'picture-metadata',
    )
    expect(found?.items).toContain('word/media/shot.png: text, Exif, time')
    const out = await removeHiddenData(source, 'docx', ['picture-metadata'])
    const after = unzipSync(out)['word/media/shot.png']!
    expect(latin(after)).not.toContain('Jane Doe')
    expect(latin(after)).not.toContain('GPS')
    expect(after).toEqual(pngWith())
  })

  /** `docx` with the picture at `name`, then what inspect finds and what clean leaves of it */
  async function cleanPicture(name: string, bytes: Uint8Array, ext: string, type: string) {
    const source = patch(hiddenDocx(), {
      [`word/media/${name}`]: bytes,
      'word/_rels/document.xml.rels': addRels(rel('rId30', 'image', `media/${name}`)),
      '[Content_Types].xml': addTypes(`<Default Extension="${ext}" ContentType="${type}"/>`),
    })
    const found = (await inspectHiddenData(source, 'docx')).find(
      (f) => f.category === 'picture-metadata',
    )
    const out = await removeHiddenData(source, 'docx', ['picture-metadata'])
    return { items: found?.items ?? [], after: unzipSync(out)[`word/media/${name}`]! }
  }

  it('WebP metadata chunks are cut and its header follows', async () => {
    // the Exif chunk's odd size is padded to an even one
    const webp = webpWith(['EXIF', 'MM\0*GPS'], ['XMP ', '<x:xmpmeta>Jane Doe</x:xmpmeta>'])
    const { items, after } = await cleanPicture('shot.webp', webp, 'webp', 'image/webp')
    expect(items).toContain('word/media/shot.webp: Exif, XMP')
    expect(latin(after)).not.toContain('Jane Doe')
    expect(latin(after)).not.toContain('GPS')
    expect(after).toEqual(webpWith())
    // bytes after the RIFF size stay after it; a picture is found by its bytes, not its name
    const tail = await cleanPicture('image1.bin', join(webp, [0]), 'bin', 'image/webp')
    expect(tail.items).toContain('word/media/image1.bin: Exif, XMP')
    expect(tail.after).toEqual(join(webpWith(), [0]))
  })

  it('Content Credentials (C2PA) are cut from JPEG and PNG, other JUMBF stays', async () => {
    // APP11: CI "JP", box instance, sequence, then the box header; the label in the first only
    const app11 = (instance: number, sequence: number, payload: string) => {
      const body = [
        0x4a,
        0x50,
        0,
        instance,
        0,
        0,
        0,
        sequence,
        0,
        0,
        0,
        0,
        ...strToU8('jumb'),
        ...strToU8(payload),
      ]
      return Uint8Array.from([0xff, 0xeb, (body.length + 2) >> 8, (body.length + 2) & 255, ...body])
    }
    const photo = plainPhoto()
    const credentials = [app11(1, 1, 'jumdc2pa Jane Doe camera'), app11(1, 2, 'Jane Doe part 2')]
    const other = app11(2, 1, 'jumd hdr gain map')
    const jpeg = join(photo.subarray(0, 2), ...credentials, other, photo.subarray(2))
    const { items, after } = await cleanPicture('photo.jpg', jpeg, 'jpg', 'image/jpeg')
    expect(items).toContain('word/media/photo.jpg: C2PA')
    expect(latin(after)).not.toContain('Jane Doe')
    expect(after).toEqual(join(photo.subarray(0, 2), other, photo.subarray(2)))
    const png = pngWith(['caBX', 'c2pa Jane Doe'])
    const cleaned = await cleanPicture('shot.png', png, 'png', 'image/png')
    expect(cleaned.items).toContain('word/media/shot.png: C2PA')
    expect(cleaned.after).toEqual(pngWith())
  })

  it('GIF comments and application data are cut, the animation loop stays', async () => {
    const gif = gifWith(true, true)
    const { items, after } = await cleanPicture('anim.gif', gif, 'gif', 'image/gif')
    expect(items).toContain('word/media/anim.gif: comment, XMP')
    expect(latin(after)).not.toContain('Jane Doe')
    expect(after).toEqual(gifWith(false, false))
    expect(latin(after)).toContain('NETSCAPE2.0')
    // the other loop block stays; a GIF without its trailer is left as it is
    const animexts = gifWith(false, false, 'ANIMEXTS1.0')
    expect((await cleanPicture('a.gif', animexts, 'gif', 'image/gif')).after).toEqual(animexts)
    const cut = gifWith(true, false).subarray(0, -1)
    expect((await cleanPicture('b.gif', cut, 'gif', 'image/gif')).after).toEqual(cut)
  })

  it('TIFF metadata is blanked in place, the picture and its other tags stay', async () => {
    const tiff = tiffWith(true)
    const { items, after } = await cleanPicture('scan.tif', tiff, 'tif', 'image/tiff')
    expect(items).toContain('word/media/scan.tif: XMP, Exif')
    expect(latin(after)).not.toContain('Jane Doe')
    // no offset moves: the directory keeps the plain picture's entries and next offset, and
    // the dropped entries and everything they pointed at are zeros
    expect(after.length).toBe(tiff.length)
    const plain = tiffWith(false)
    expect(after.subarray(0, 8)).toEqual(tiff.subarray(0, 8))
    expect(after.subarray(8, plain.length)).toEqual(plain.subarray(8))
    expect(after.subarray(plain.length).every((v) => v === 0)).toBe(true)
    const named = (items: string[]) => items.filter((i) => i.includes('.tif'))
    expect(named((await cleanPicture('scan.tif', after, 'tif', 'image/tiff')).items)).toEqual([])
    // a TIFF whose tag points past its end is left as it is
    const cut = tiff.subarray(0, -1)
    const left = await cleanPicture('cut.tif', cut, 'tif', 'image/tiff')
    expect(named(left.items)).toEqual([])
    expect(left.after).toEqual(cut)
  })

  it('a UTF-16 part is read and written back as UTF-8', async () => {
    const core = `<?xml version="1.0" encoding="UTF-16" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Plan</dc:title><dc:creator>Utf Sixteen</dc:creator><cp:revision>2</cp:revision></cp:coreProperties>`
    const utf16 = new Uint8Array(2 + core.length * 2)
    utf16.set([0xff, 0xfe])
    for (let i = 0; i < core.length; i++) {
      utf16[2 + i * 2] = core.charCodeAt(i) & 255
      utf16[3 + i * 2] = core.charCodeAt(i) >> 8
    }
    const source = patch(hiddenDocx(), { 'docProps/core.xml': utf16 })
    const found = (await inspectHiddenData(source, 'docx')).find((f) => f.category === 'properties')
    expect(found?.items).toContain('author: Utf Sixteen')
    const out = await removeHiddenData(source, 'docx', ['properties'])
    const after = text(out, 'docProps/core.xml')!
    expect(after).toMatch(/^<\?xml version="1.0" encoding="UTF-8"/)
    expect(after).not.toContain('Utf Sixteen')
    expect(after).toContain('<cp:revision>2</cp:revision>')
  })
})

/** A 1 x 1 PNG with the given chunks between its header and its pixels. */
function pngWith(...extra: [type: string, data: string][]): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length)
    const view = new DataView(out.buffer)
    view.setUint32(0, data.length)
    out.set(strToU8(type), 4)
    out.set(data, 8)
    let c = 0xffffffff
    for (const b of out.subarray(4, 8 + data.length)) c = crcTable[(c ^ b) & 255]! ^ (c >>> 8)
    view.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0)
    return out
  }
  const parts = [
    Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', Uint8Array.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0])),
    ...extra.map(([type, data]) => chunk(type, strToU8(data))),
    chunk('IDAT', Uint8Array.from([0x78, 0x9c, 0x63, 0x60, 0, 0, 0, 2, 0, 1])),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) out.set(p, (at += p.length) - p.length)
  return out
}

const join = (...parts: (Uint8Array | number[] | string)[]) => {
  const arrays = parts.map((p) =>
    typeof p === 'string' ? strToU8(p) : p instanceof Uint8Array ? p : Uint8Array.from(p),
  )
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0))
  let at = 0
  for (const a of arrays) out.set(a, (at += a.length) - a.length)
  return out
}
const u32le = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24]

/** A 1 x 1 extended WebP with the given chunks after its pixels, flagged in its header. */
function webpWith(...extra: [type: string, data: string][]): Uint8Array {
  const chunk = (type: string, data: Uint8Array) =>
    join(type, u32le(data.length), data, data.length % 2 ? [0] : [])
  const flags =
    (extra.some(([t]) => t === 'EXIF') ? 0x08 : 0) | (extra.some(([t]) => t === 'XMP ') ? 0x04 : 0)
  const body = join(
    'WEBP',
    chunk('VP8X', Uint8Array.from([flags, 0, 0, 0, 0, 0, 0, 0, 0, 0])),
    chunk(
      'VP8L',
      Uint8Array.from([0x2f, 0, 0, 0, 0x10, 0x07, 0x10, 0x11, 0x11, 0x88, 0x88, 0xfe, 0x07, 0]),
    ),
    ...extra.map(([type, data]) => chunk(type, strToU8(data))),
  )
  return join('RIFF', u32le(body.length), body)
}

/**
 * A 1 x 1 grey TIFF, little-endian, its pixel before its directory; with an XMP packet and an
 * Exif directory naming the camera's owner after it when asked.
 */
function tiffWith(meta: boolean): Uint8Array {
  const u16le = (n: number) => [n & 255, n >> 8]
  const entry = (tag: number, type: number, count: number, value: number) =>
    join(u16le(tag), u16le(type), u32le(count), u32le(value))
  const xmp = '<x:xmpmeta>Jane Doe</x:xmpmeta>'
  const owner = 'Jane Doe\0'
  const count = meta ? 11 : 9
  const xmpAt = 10 + 2 + 12 * count + 4
  const exifAt = xmpAt + xmp.length
  return join(
    'II',
    u16le(42),
    u32le(10),
    [0x80, 0],
    u16le(count),
    ...[256, 257, 258, 259, 262, 273, 277, 278, 279].map((tag) =>
      tag === 273 ? entry(tag, 4, 1, 8) : entry(tag, 3, 1, tag === 258 ? 8 : 1),
    ),
    meta ? join(entry(700, 1, xmp.length, xmpAt), entry(34665, 4, 1, exifAt)) : [],
    u32le(0),
    meta ? join(xmp, u16le(1), entry(42032, 2, owner.length, exifAt + 18), u32le(0), owner) : [],
  )
}

/** A 1 x 1 GIF that loops (NETSCAPE2.0), with a comment and an XMP block when asked. */
function gifWith(comment: boolean, xmp: boolean, loop = 'NETSCAPE2.0'): Uint8Array {
  const blocks = (text: string) =>
    join(...[...text.matchAll(/[^]{1,255}/g)].map((m) => join([m[0].length], m[0])), [0])
  return join(
    'GIF89a',
    [1, 0, 1, 0, 0x80, 0, 0],
    [0, 0, 0, 255, 255, 255],
    [0x21, 0xff, 11],
    loop,
    [3, 1, 0, 0, 0],
    comment ? join([0x21, 0xfe], blocks('Jane Doe was here')) : [],
    xmp ? join([0x21, 0xff, 11], 'XMP DataXMP', blocks('<x:xmpmeta>Jane Doe</x:xmpmeta>')) : [],
    [0x21, 0xf9, 4, 0, 0, 0, 0, 0],
    [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0],
    [2, 2, 0x4c, 0x01, 0],
    [0x3b],
  )
}
