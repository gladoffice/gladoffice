// SPDX-License-Identifier: Apache-2.0
// Nothing a removed category held stays anywhere in the package (docs/spec/office-hidden-data.md,
// Acceptance): each test unzips the result and searches every part.
import { describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { inspectHiddenData, removeHiddenData } from '../src/hidden-data/index'
import {
  HEAD,
  X,
  XLSX_STYLES,
  hiddenDocx,
  hiddenPptx,
  plainPhoto,
  rels,
  types,
  zip,
  type Files,
} from './hidden-fixtures'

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

  it('hidden runs take their pictures with them', async () => {
    const source = docxWith(
      `<w:p><w:r><w:t>Shown</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr>${picture('rId20')}</w:r></w:p>`,
    )
    const out = await removeHiddenData(source, 'docx', ['hidden-text'])
    expect(holding(out, 'SECRET-PICTURE')).toEqual([])
    expect(text(out, 'word/document.xml')).toContain('Shown')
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

const CHART = `${HEAD}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Hidden!$A$1</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="1"/><c:pt idx="0"><c:v>123456</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser><c:ser><c:idx val="1"/><c:order val="1"/><c:tx><c:strRef><c:f>Visible!$D$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Pay 123456</c:v></c:pt></c:strCache></c:strRef></c:tx><c:val><c:numRef><c:f>Visible!$B$2</c:f><c:numCache><c:ptCount val="1"/><c:pt idx="0"><c:v>246912</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`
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
              '<c r="B2"><f>B1*2</f><v>246912</v></c>',
            ) + '<drawing r:id="rId1"/>',
          rels: [['rId1', 'drawing', '../drawings/drawing1.xml']],
        },
        { name: 'Hidden', state: 'hidden', xml: rows('<c r="A1"><v>123456</v></c>') },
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
    const sheet = text(out, 'xl/worksheets/sheet1.xml')!
    expect(sheet).toContain('<c r="B1"><f>#REF!</f></c>')
    expect(sheet).toContain('<c r="B2"><f>B1*2</f></c>')
    expect(text(out, 'xl/workbook.xml')).toMatch(/<calcPr [^>]*fullCalcOnLoad="1"/)
    const chart = text(out, 'xl/charts/chart1.xml')!
    expect(chart).toContain('<c:f>#REF!</c:f>')
    expect(chart).not.toMatch(/numCache|strCache/)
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
    expect(sheet).toContain('<c r="A2"><f>B2*2</f><v>4</v></c>')
    expect(sheet).toContain('<c r="A3"><f>B3*2</f><v>6</v></c>')
  })

  it('a table reference is no external link', async () => {
    const source = xlsx(
      [
        {
          name: 'Budget',
          xml: rows(
            '<c r="A1"><f>SUM(Budget[2025])</f><v>10</v></c><c r="B1"><f>SUM(Budget[[#This Row],[2025]])</f><v>3</v></c><c r="C1"><f>[1]Rates!A1</f><v>7</v></c>',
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

  it('image-only speaker notes are found', async () => {
    const pic = `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Shot"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId9"/></p:blipFill><p:spPr/></p:pic>`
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
