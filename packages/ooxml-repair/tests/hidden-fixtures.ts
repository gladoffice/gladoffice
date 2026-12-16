// SPDX-License-Identifier: Apache-2.0
// Hand-built Word, Excel and PowerPoint packages holding every kind of hidden data
// (docs/spec/office-hidden-data.md). `tools/gen-hidden-fixtures.ts` writes them to
// tests/fixtures/ for the CLI tests and the E2E specs.
import { strToU8, zipSync } from 'fflate'

const MTIME = new Date(2026, 0, 1)
export const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'
const O = 'application/vnd.openxmlformats-officedocument.'

/** A tiny baseline JPEG (2 x 2 pixels). */
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDHooorhPqD/9k=',
  ),
  (c) => c.charCodeAt(0),
)

const segment = (marker: number, body: Uint8Array) => {
  const out = new Uint8Array(body.length + 4)
  out.set([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255])
  out.set(body, 4)
  return out
}
const bytesOf = (...parts: (Uint8Array | number[] | string)[]) => {
  const arrays = parts.map((p) =>
    typeof p === 'string' ? strToU8(p) : p instanceof Uint8Array ? p : Uint8Array.from(p),
  )
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0))
  let at = 0
  for (const a of arrays) out.set(a, (at += a.length) - a.length)
  return out
}

/** Exif (big-endian): Orientation 6 and a GPS IFD with GPSVersionID. */
const EXIF = segment(
  0xe1,
  bytesOf(
    'Exif\0\0',
    [0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8],
    // IFD0: two entries
    [0, 2],
    [0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0],
    [0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38],
    [0, 0, 0, 0],
    // GPS IFD at 38: GPSVersionID 2.2.0.0
    [0, 1],
    [0, 0, 0, 1, 0, 0, 0, 4, 2, 2, 0, 0],
    [0, 0, 0, 0],
  ),
)
const XMP = segment(
  0xe1,
  bytesOf(
    'http://ns.adobe.com/xap/1.0/\0',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><dc:creator>Jane Doe</dc:creator></x:xmpmeta>',
  ),
)
const IPTC = segment(0xed, bytesOf('Photoshop 3.0\0', '8BIM', [4, 4, 0, 0, 0, 0, 0, 0]))
const COMMENT = segment(0xfe, bytesOf("Jane's phone"))

/** The JPEG with Exif (orientation and GPS), XMP, IPTC and a comment after its JFIF header. */
export function photoWithMetadata(): Uint8Array {
  const app0End = 4 + ((JPEG[4]! << 8) | JPEG[5]!)
  return bytesOf(JPEG.subarray(0, app0End), EXIF, XMP, IPTC, COMMENT, JPEG.subarray(app0End))
}
/** The same picture with no metadata. */
export const plainPhoto = () => JPEG.slice()

export type Files = Record<string, string | Uint8Array>

export function zip(files: Files): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([name, data]) => [
        name,
        [typeof data === 'string' ? strToU8(data) : data, { mtime: MTIME }],
      ]),
    ),
  )
}

export const rels = (list: [id: string, type: string, target: string, external?: boolean][]) =>
  `${HEAD}<Relationships xmlns="${PKG}">${list
    .map(
      ([id, type, target, external]) =>
        `<Relationship Id="${id}" Type="${type.includes('/') ? type : `${R}/${type}`}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')}</Relationships>`

export const types = (overrides: Record<string, string>, defaults: Record<string, string> = {}) =>
  `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>${Object.entries(
    defaults,
  )
    .map(([e, t]) => `<Default Extension="${e}" ContentType="${t}"/>`)
    .join('')}${Object.entries(overrides)
    .map(([p, t]) => `<Override PartName="/${p}" ContentType="${t}"/>`)
    .join('')}</Types>`

const CORE = `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Secret plan</dc:title><dc:subject>Takeover</dc:subject><dc:creator>Jane Doe</dc:creator><cp:keywords>merger</cp:keywords><cp:lastModifiedBy>John Roe</cp:lastModifiedBy><cp:revision>3</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-01-02T00:00:00Z</dcterms:modified></cp:coreProperties>`
const app = (titles: string[]) =>
  `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Microsoft Office</Application><Manager>Big Boss</Manager><Company>Acme Corp</Company><HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>Parts</vt:lpstr></vt:variant><vt:variant><vt:i4>${titles.length}</vt:i4></vt:variant></vt:vector></HeadingPairs><TitlesOfParts><vt:vector size="${titles.length}" baseType="lpstr">${titles.map((t) => `<vt:lpstr>${t}</vt:lpstr>`).join('')}</vt:vector></TitlesOfParts><AppVersion>16.0000</AppVersion></Properties>`
const CUSTOM = `${HEAD}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Client"><vt:lpwstr>Contoso</vt:lpwstr></property></Properties>`
const CUSTOM_XML = `${HEAD}<root xmlns="urn:acme"><owner>jane@acme.example</owner></root>`
const CUSTOM_XML_PROPS = `${HEAD}<ds:datastoreItem ds:itemID="{11111111-2222-3333-4444-555555555555}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"><ds:schemaRefs/></ds:datastoreItem>`

const ROOT_RELS = (main: string) =>
  rels([
    ['rId1', 'officeDocument', main],
    ['rId2', `${PKG}/metadata/core-properties`, 'docProps/core.xml'],
    ['rId3', 'extended-properties', 'docProps/app.xml'],
    ['rId4', 'custom-properties', 'docProps/custom.xml'],
  ])
const PROPS_TYPES = {
  'docProps/core.xml': 'application/vnd.openxmlformats-package.core-properties+xml',
  'docProps/app.xml': `${O}extended-properties+xml`,
  'docProps/custom.xml': `${O}custom-properties+xml`,
  'customXml/itemProps1.xml': `${O}customXmlProperties+xml`,
}
const customXmlParts = (): Files => ({
  'customXml/item1.xml': CUSTOM_XML,
  'customXml/itemProps1.xml': CUSTOM_XML_PROPS,
  'customXml/_rels/item1.xml.rels': rels([['rId1', 'customXmlProps', 'itemProps1.xml']]),
})
const VBA = bytesOf('VBA project of Jane Doe')
const VBA_TYPE = 'application/vnd.ms-office.vbaProject'

const W =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml"'

const docPicture = (id: number, link: boolean) =>
  `<w:r><w:drawing><wp:inline><wp:extent cx="190500" cy="190500"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="photo.jpg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId10"${link ? ' r:link="rId11"' : ''}/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="190500" cy="190500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`

/** A Word document with every docx category; `macros` makes it a docm with a VBA project. */
export function hiddenDocx({ macros = false } = {}): Uint8Array {
  const document = `${HEAD}<w:document ${W}><w:body>
<w:p><w:r><w:t xml:space="preserve">Visible </w:t></w:r><w:ins w:id="1" w:author="Jane Doe" w:date="2026-01-01T00:00:00Z"><w:r><w:t>inserted</w:t></w:r></w:ins><w:del w:id="2" w:author="Jane Doe" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>deleted</w:delText></w:r></w:del><w:r><w:rPr><w:vanish/></w:rPr><w:t>secret</w:t></w:r></w:p>
<w:p><w:commentRangeStart w:id="0"/><w:r><w:t>commented</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="0"/></w:r></w:p>
<w:p><w:r><w:rPr><w:b/><w:rPrChange w:id="3" w:author="John Roe" w:date="2026-01-01T00:00:00Z"><w:rPr/></w:rPrChange></w:rPr><w:t>bolded</w:t></w:r></w:p>
<w:p><w:pPr><w:rPr><w:del w:id="4" w:author="Jane Doe" w:date="2026-01-01T00:00:00Z"/></w:rPr></w:pPr><w:r><w:t xml:space="preserve">joined </w:t></w:r></w:p>
<w:p><w:r><w:t>next</w:t></w:r></w:p>
<w:p>${docPicture(1, true)}</w:p>
<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  const comments = `${HEAD}<w:comments ${W}><w:comment w:id="0" w:author="Jane Doe" w:date="2026-01-01T00:00:00Z" w:initials="JD"><w:p w14:paraId="00000001" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:r><w:t>Do not share</w:t></w:r></w:p></w:comment></w:comments>`
  const commentsExtended = `${HEAD}<w15:commentsEx ${W}><w15:commentEx w15:paraId="00000001" w15:done="0"/></w15:commentsEx>`
  const people = `${HEAD}<w15:people ${W}><w15:person w15:author="Jane Doe"><w15:presenceInfo w15:providerId="AD" w15:userId="jane@acme.example"/></w15:person></w15:people>`
  const settings = `${HEAD}<w:settings ${W}><w:attachedTemplate r:id="rId1"/><w:defaultTabStop w:val="720"/><w:compat/><w:docVars><w:docVar w:name="ClientName" w:val="Contoso"/></w:docVars></w:settings>`
  const main = macros
    ? 'application/vnd.ms-word.document.macroEnabled.main+xml'
    : `${O}wordprocessingml.document.main+xml`
  return zip({
    '[Content_Types].xml': types(
      {
        'word/document.xml': main,
        'word/settings.xml': `${O}wordprocessingml.settings+xml`,
        'word/comments.xml': `${O}wordprocessingml.comments+xml`,
        'word/commentsExtended.xml':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml',
        'word/people.xml':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.people+xml',
        ...PROPS_TYPES,
        ...(macros ? { 'word/vbaData.xml': 'application/vnd.ms-word.vbaData+xml' } : {}),
      },
      macros ? { bin: VBA_TYPE } : {},
    ),
    '_rels/.rels': ROOT_RELS('word/document.xml'),
    'docProps/core.xml': CORE,
    'docProps/app.xml': app(['Secret plan']),
    'docProps/custom.xml': CUSTOM,
    'word/document.xml': document,
    'word/_rels/document.xml.rels': rels([
      ['rId1', 'settings', 'settings.xml'],
      ['rId2', 'comments', 'comments.xml'],
      [
        'rId3',
        'http://schemas.microsoft.com/office/2011/relationships/commentsExtended',
        'commentsExtended.xml',
      ],
      ['rId4', 'http://schemas.microsoft.com/office/2011/relationships/people', 'people.xml'],
      ['rId5', 'customXml', '../customXml/item1.xml'],
      ['rId10', 'image', 'media/photo.jpg'],
      ['rId11', 'image', 'file:///C:/Users/jane/Pictures/photo.jpg', true],
      ...(macros
        ? ([
            [
              'rId12',
              'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
              'vbaProject.bin',
            ],
          ] as [string, string, string][])
        : []),
    ]),
    'word/settings.xml': settings,
    'word/_rels/settings.xml.rels': rels([
      ['rId1', 'attachedTemplate', 'file:///C:/Users/jane/Templates/Secret.dotm', true],
    ]),
    'word/comments.xml': comments,
    'word/commentsExtended.xml': commentsExtended,
    'word/people.xml': people,
    'word/media/photo.jpg': photoWithMetadata(),
    ...customXmlParts(),
    ...(macros
      ? {
          'word/vbaProject.bin': VBA,
          'word/_rels/vbaProject.bin.rels': rels([
            [
              'rId1',
              'http://schemas.microsoft.com/office/2006/relationships/wordVbaData',
              'vbaData.xml',
            ],
          ]),
          'word/vbaData.xml': `${HEAD}<wne:vbaSuppData xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml"/>`,
        }
      : {}),
  })
}

/** A Word document with none of the categories. */
export function cleanDocx(): Uint8Array {
  return zip({
    '[Content_Types].xml': types({ 'word/document.xml': `${O}wordprocessingml.document.main+xml` }),
    '_rels/.rels': rels([['rId1', 'officeDocument', 'word/document.xml']]),
    'word/document.xml': `${HEAD}<w:document ${W}><w:body><w:p><w:r><w:t>Plain</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`,
  })
}

export const X =
  'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
export const XLSX_STYLES = `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

/** An Excel workbook with every xlsx category; `macros` makes it an xlsm. */
export function hiddenXlsx({ macros = false } = {}): Uint8Array {
  const workbook = `${HEAD}<workbook ${X}><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Visible" sheetId="1" r:id="rId1"/><sheet name="Hidden" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Deep" sheetId="3" state="veryHidden" r:id="rId3"/><sheet name="Last" sheetId="4" r:id="rId4"/></sheets><externalReferences><externalReference r:id="rId8"/></externalReferences><definedNames><definedName name="_xlnm.Print_Area" localSheetId="1">Hidden!$A$1:$B$2</definedName><definedName name="_xlnm.Print_Area" localSheetId="3">Last!$A$1:$B$2</definedName><definedName name="Linked">[1]Data!$A$1</definedName><definedName name="Secret">Hidden!$A$1</definedName></definedNames><calcPr calcId="191029"/></workbook>`
  const sheet1 = `${HEAD}<worksheet ${X}><dimension ref="A1:D3"/><cols><col min="4" max="4" width="0" hidden="1" customWidth="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><f>Hidden!A1*2</f><v>84</v></c><c r="C1"><f>[1]Data!A1</f><v>7</v></c><c r="D1"><v>5</v></c></row><row r="2"><c r="A2"><f>'Deep'!A1&amp;"x"</f><v>vhx</v></c></row><row r="3" hidden="1"><c r="A3" t="s"><v>1</v></c></row></sheetData><drawing r:id="rId1"/><legacyDrawing r:id="rId2"/></worksheet>`
  const sheet2 = `${HEAD}<worksheet ${X}><sheetData><row r="1"><c r="A1"><v>42</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c></row></sheetData></worksheet>`
  const sheet3 = `${HEAD}<worksheet ${X}><sheetData><row r="1"><c r="A1" t="s"><v>3</v></c></row></sheetData></worksheet>`
  const sheet4 = `${HEAD}<worksheet ${X}><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`
  const strings = `${HEAD}<sst ${X} count="4" uniqueCount="4"><si><t>Hello</t></si><si><t>row secret</t></si><si><t>hidden sheet secret</t></si><si><t>vh</t></si></sst>`
  const comments = `${HEAD}<comments ${X}><authors><author>Jane Doe</author></authors><commentList><comment ref="A1" authorId="0"><text><r><t>Check this</t></r></text></comment></commentList></comments>`
  const vml = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype><v:shape id="_x0000_s1025" type="#_x0000_t202" style="position:absolute;visibility:hidden"><x:ClientData ObjectType="Note"><x:Row>0</x:Row><x:Column>0</x:Column></x:ClientData></v:shape></xml>`
  const threaded = `${HEAD}<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="B1" dT="2026-01-01T00:00:00.00" personId="{AAAAAAAA-0000-0000-0000-000000000001}" id="{BBBBBBBB-0000-0000-0000-000000000001}"><text>Who wrote this?</text></threadedComment></ThreadedComments>`
  const persons = `${HEAD}<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="Jane Doe" id="{AAAAAAAA-0000-0000-0000-000000000001}" userId="jane@acme.example" providerId="AD"/></personList>`
  const drawing = `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><xdr:oneCellAnchor><xdr:from><xdr:col>5</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="190500" cy="190500"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Picture 1"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`
  const external = `${HEAD}<externalLink ${X}><externalBook r:id="rId1"><sheetNames><sheetName val="Data"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1"><v>7</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>`
  const calcChain = `${HEAD}<calcChain ${X}><c r="B1" i="1"/><c r="C1"/><c r="A2"/></calcChain>`
  const ws = `${O}spreadsheetml.worksheet+xml`
  return zip({
    '[Content_Types].xml': types(
      {
        'xl/workbook.xml': macros
          ? 'application/vnd.ms-excel.sheet.macroEnabled.main+xml'
          : `${O}spreadsheetml.sheet.main+xml`,
        'xl/worksheets/sheet1.xml': ws,
        'xl/worksheets/sheet2.xml': ws,
        'xl/worksheets/sheet3.xml': ws,
        'xl/worksheets/sheet4.xml': ws,
        'xl/styles.xml': `${O}spreadsheetml.styles+xml`,
        'xl/sharedStrings.xml': `${O}spreadsheetml.sharedStrings+xml`,
        'xl/comments1.xml': `${O}spreadsheetml.comments+xml`,
        'xl/threadedComments/threadedComment1.xml': 'application/vnd.ms-excel.threadedcomments+xml',
        'xl/persons/person.xml': 'application/vnd.ms-excel.person+xml',
        'xl/drawings/drawing1.xml': `${O}drawing+xml`,
        'xl/externalLinks/externalLink1.xml': `${O}spreadsheetml.externalLink+xml`,
        'xl/calcChain.xml': `${O}spreadsheetml.calcChain+xml`,
        ...PROPS_TYPES,
      },
      { vml: `${O}vmlDrawing`, ...(macros ? { bin: VBA_TYPE } : {}) },
    ),
    '_rels/.rels': ROOT_RELS('xl/workbook.xml'),
    'docProps/core.xml': CORE,
    'docProps/app.xml': app(['Visible', 'Hidden', 'Deep', 'Last']),
    'docProps/custom.xml': CUSTOM,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': rels([
      ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
      ['rId2', 'worksheet', 'worksheets/sheet2.xml'],
      ['rId3', 'worksheet', 'worksheets/sheet3.xml'],
      ['rId4', 'worksheet', 'worksheets/sheet4.xml'],
      ['rId5', 'styles', 'styles.xml'],
      ['rId6', 'sharedStrings', 'sharedStrings.xml'],
      [
        'rId7',
        'http://schemas.microsoft.com/office/2017/10/relationships/person',
        'persons/person.xml',
      ],
      ['rId8', 'externalLink', 'externalLinks/externalLink1.xml'],
      ['rId9', 'calcChain', 'calcChain.xml'],
      ['rId10', 'customXml', '../customXml/item1.xml'],
      ...(macros
        ? ([
            [
              'rId11',
              'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
              'vbaProject.bin',
            ],
          ] as [string, string, string][])
        : []),
    ]),
    'xl/worksheets/sheet1.xml': sheet1,
    'xl/worksheets/_rels/sheet1.xml.rels': rels([
      ['rId1', 'drawing', '../drawings/drawing1.xml'],
      ['rId2', 'vmlDrawing', '../drawings/vmlDrawing1.vml'],
      ['rId3', 'comments', '../comments1.xml'],
      [
        'rId4',
        'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment',
        '../threadedComments/threadedComment1.xml',
      ],
    ]),
    'xl/worksheets/sheet2.xml': sheet2,
    'xl/worksheets/sheet3.xml': sheet3,
    'xl/worksheets/sheet4.xml': sheet4,
    'xl/styles.xml': XLSX_STYLES,
    'xl/sharedStrings.xml': strings,
    'xl/comments1.xml': comments,
    'xl/drawings/vmlDrawing1.vml': vml,
    'xl/threadedComments/threadedComment1.xml': threaded,
    'xl/persons/person.xml': persons,
    'xl/drawings/drawing1.xml': drawing,
    'xl/drawings/_rels/drawing1.xml.rels': rels([['rId1', 'image', '../media/photo.jpg']]),
    'xl/media/photo.jpg': photoWithMetadata(),
    'xl/externalLinks/externalLink1.xml': external,
    'xl/externalLinks/_rels/externalLink1.xml.rels': rels([
      ['rId1', 'externalLinkPath', 'file:///C:/Users/jane/Budget.xlsx', true],
    ]),
    'xl/calcChain.xml': calcChain,
    ...customXmlParts(),
    ...(macros ? { 'xl/vbaProject.bin': VBA } : {}),
  })
}

const P =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const GROUP =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
const textBox = (id: number, text: string, link = '') =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="914400" y="914400"/><a:ext cx="4572000" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US">${link}</a:rPr><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
const slide = (body: string, attrs = '', ext = '') =>
  `${HEAD}<p:sld ${P}${attrs}><p:cSld><p:spTree>${GROUP}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${ext}</p:sld>`
const notes = (text: string) =>
  `${HEAD}<p:notes ${P}><p:cSld><p:spTree>${GROUP}${textBox(2, text)}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
const PICTURE = `<p:pic><p:nvPicPr><p:cNvPr id="3" name="Picture 2"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId4"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="190500" cy="190500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
const LAYOUT = 'slideLayout'

/** A PowerPoint deck with every pptx category; `macros` makes it a pptm. */
export function hiddenPptx({ macros = false } = {}): Uint8Array {
  const presentation = `${HEAD}<p:presentation ${P}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:custShowLst><p:custShow name="Short" id="0"><p:sldLst><p:sld r:id="rId3"/><p:sld r:id="rId4"/></p:sldLst></p:custShow></p:custShowLst><p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"><p14:section name="All" id="{CCCCCCCC-0000-0000-0000-000000000001}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="257"/><p14:sldId id="258"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>`
  const sl = `${O}presentationml.slide+xml`
  const nt = `${O}presentationml.notesSlide+xml`
  const master = `${HEAD}<p:sldMaster ${P}><p:cSld><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`
  const layout = `${HEAD}<p:sldLayout ${P} type="blank"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
  const notesMaster = `${HEAD}<p:notesMaster ${P}><p:cSld><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:notesMaster>`
  const modernExt =
    '<p:extLst><p:ext uri="{6950BFC3-D8DA-4A85-94F7-54DA5524770B}"><p188:commentRel xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main" r:id="rId3"/></p:ext></p:extLst>'
  const theme = THEME
  return zip({
    '[Content_Types].xml': types(
      {
        'ppt/presentation.xml': macros
          ? 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml'
          : `${O}presentationml.presentation.main+xml`,
        'ppt/slideMasters/slideMaster1.xml': `${O}presentationml.slideMaster+xml`,
        'ppt/slideLayouts/slideLayout1.xml': `${O}presentationml.slideLayout+xml`,
        'ppt/notesMasters/notesMaster1.xml': `${O}presentationml.notesMaster+xml`,
        'ppt/theme/theme1.xml': `${O}theme+xml`,
        'ppt/theme/theme2.xml': `${O}theme+xml`,
        'ppt/slides/slide1.xml': sl,
        'ppt/slides/slide2.xml': sl,
        'ppt/slides/slide3.xml': sl,
        'ppt/notesSlides/notesSlide1.xml': nt,
        'ppt/notesSlides/notesSlide2.xml': nt,
        'ppt/comments/comment1.xml': `${O}presentationml.comments+xml`,
        'ppt/commentAuthors.xml': `${O}presentationml.commentAuthors+xml`,
        'ppt/comments/modernComment_102_1.xml': 'application/vnd.ms-powerpoint.comments+xml',
        'ppt/authors.xml': 'application/vnd.ms-powerpoint.authors+xml',
        ...PROPS_TYPES,
      },
      macros ? { bin: VBA_TYPE } : {},
    ),
    '_rels/.rels': ROOT_RELS('ppt/presentation.xml'),
    'docProps/core.xml': CORE,
    'docProps/app.xml': app(['Visible', 'Hidden secret', 'Third']),
    'docProps/custom.xml': CUSTOM,
    'ppt/presentation.xml': presentation,
    'ppt/_rels/presentation.xml.rels': rels([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'slide', 'slides/slide1.xml'],
      ['rId3', 'slide', 'slides/slide2.xml'],
      ['rId4', 'slide', 'slides/slide3.xml'],
      ['rId5', 'notesMaster', 'notesMasters/notesMaster1.xml'],
      ['rId6', 'theme', 'theme/theme1.xml'],
      ['rId7', 'commentAuthors', 'commentAuthors.xml'],
      ['rId8', 'http://schemas.microsoft.com/office/2018/10/relationships/authors', 'authors.xml'],
      ['rId9', 'customXml', '../customXml/item1.xml'],
      ...(macros
        ? ([
            [
              'rId10',
              'http://schemas.microsoft.com/office/2006/relationships/vbaProject',
              'vbaProject.bin',
            ],
          ] as [string, string, string][])
        : []),
    ]),
    'ppt/slideMasters/slideMaster1.xml': master,
    'ppt/slideMasters/_rels/slideMaster1.xml.rels': rels([
      ['rId1', LAYOUT, '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'theme', '../theme/theme1.xml'],
    ]),
    'ppt/slideLayouts/slideLayout1.xml': layout,
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels': rels([
      ['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml'],
    ]),
    'ppt/notesMasters/notesMaster1.xml': notesMaster,
    'ppt/notesMasters/_rels/notesMaster1.xml.rels': rels([
      ['rId1', 'theme', '../theme/theme2.xml'],
    ]),
    'ppt/theme/theme1.xml': theme,
    'ppt/theme/theme2.xml': theme,
    'ppt/slides/slide1.xml': slide(
      textBox(2, 'Visible', '<a:hlinkClick r:id="rId5" action="ppaction://hlinksldjump"/>') +
        PICTURE,
    ),
    'ppt/slides/_rels/slide1.xml.rels': rels([
      ['rId1', LAYOUT, '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'notesSlide', '../notesSlides/notesSlide1.xml'],
      ['rId3', 'comments', '../comments/comment1.xml'],
      ['rId4', 'image', '../media/photo.jpg'],
      ['rId5', 'slide', 'slide2.xml'],
    ]),
    'ppt/slides/slide2.xml': slide(textBox(2, 'Hidden secret'), ' show="0"'),
    'ppt/slides/_rels/slide2.xml.rels': rels([
      ['rId1', LAYOUT, '../slideLayouts/slideLayout1.xml'],
      ['rId2', 'notesSlide', '../notesSlides/notesSlide2.xml'],
      ['rId3', 'image', '../media/secret.jpg'],
    ]),
    'ppt/slides/slide3.xml': slide(textBox(2, 'Third'), '', modernExt),
    'ppt/slides/_rels/slide3.xml.rels': rels([
      ['rId1', LAYOUT, '../slideLayouts/slideLayout1.xml'],
      [
        'rId3',
        'http://schemas.microsoft.com/office/2018/10/relationships/comments',
        '../comments/modernComment_102_1.xml',
      ],
    ]),
    'ppt/notesSlides/notesSlide1.xml': notes('Say the price is final'),
    'ppt/notesSlides/_rels/notesSlide1.xml.rels': rels([
      ['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'],
      ['rId2', 'slide', '../slides/slide1.xml'],
    ]),
    'ppt/notesSlides/notesSlide2.xml': notes('Hidden notes'),
    'ppt/notesSlides/_rels/notesSlide2.xml.rels': rels([
      ['rId1', 'notesMaster', '../notesMasters/notesMaster1.xml'],
      ['rId2', 'slide', '../slides/slide2.xml'],
    ]),
    'ppt/comments/comment1.xml': `${HEAD}<p:cmLst ${P}><p:cm authorId="0" dt="2026-01-01T00:00:00.000" idx="1"><p:pos x="10" y="10"/><p:text>Too long</p:text></p:cm></p:cmLst>`,
    'ppt/commentAuthors.xml': `${HEAD}<p:cmAuthorLst ${P}><p:cmAuthor id="0" name="Jane Doe" initials="JD" lastIdx="1" clrIdx="0"/></p:cmAuthorLst>`,
    'ppt/comments/modernComment_102_1.xml': `${HEAD}<p188:cmLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main"><p188:cm id="{DDDDDDDD-0000-0000-0000-000000000001}" authorId="{EEEEEEEE-0000-0000-0000-000000000001}" created="2026-01-01T00:00:00.000"><p188:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Fix the date</a:t></a:r></a:p></p188:txBody></p188:cm></p188:cmLst>`,
    'ppt/authors.xml': `${HEAD}<p188:authorLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p188="http://schemas.microsoft.com/office/powerpoint/2018/8/main"><p188:author id="{EEEEEEEE-0000-0000-0000-000000000001}" name="Jane Doe" initials="JD" userId="jane@acme.example" providerId="AD"/></p188:authorLst>`,
    'ppt/media/photo.jpg': photoWithMetadata(),
    'ppt/media/secret.jpg': plainPhoto(),
    ...customXmlParts(),
    ...(macros ? { 'ppt/vbaProject.bin': VBA } : {}),
  })
}

const THEME = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
