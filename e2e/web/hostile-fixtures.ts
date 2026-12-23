// SPDX-License-Identifier: Apache-2.0
// Hostile files for e2e/web/no-third-party-hostile.spec.ts: every way each format can point
// at another site. Each reference names its case and its way in a sentinel host that can never
// resolve (`ext-<case>.invalid`, RFC 2606) or that the test aborts (`ext-<case>.example.net`),
// so a request seen anywhere says which file and which reference asked for it.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { strToU8, zipSync, type Zippable } from 'fflate'
import { buildDocx, TINY_PNG_BASE64 } from '../../packages/docx-engine/tests/helpers/build-docx'
import { createDocument, createImage, createText } from '../../packages/artboard/src/utils/factory'
import {
  createEmbed,
  parseEmbedCode,
  type ParsedEmbed,
} from '../../packages/artboard/src/embed/embed'
import { gladJsonEntries } from '../../packages/artboard/src/export/glad-codec'
import { createMedia } from '../../packages/artboard/src/media/media'
import type { ArtboardDocument, CanvasElement } from '../../packages/artboard/src/types'
import { xhtmlDocument } from '../../packages/ebook/src/book'
import { writeKf8 } from '../../packages/ebook/src/kf8-write'
import { GLAD_MIME } from './glad-file'
import { repoRoot } from './helpers'

/** the two sentinel addresses of a reference: plain http and https */
const ext = (c: string, what: string) => ({
  http: `http://ext-${c}.invalid/${what}`,
  https: `https://ext-${c}.example.net/${what}`,
})
const sentinel = (c: string, what: string, secure = false) =>
  secure ? ext(c, what).https : ext(c, what).http

/**
 * Connection hints. No request is made for one, so neither a policy nor a request guard sees
 * it: only the name lookup it starts, and in a browser the connection.
 */
const hints = (c: string) =>
  `<link rel="dns-prefetch" href="${sentinel(c, 'dns-prefetch')}"/>` +
  `<link rel="preconnect" href="${sentinel(c, 'preconnect', true)}"/>`

export type HostileFile = { name: string; bytes: Buffer; mime: string }

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const external = (id: string, type: string, target: string) =>
  `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}" TargetMode="External"/>`
const relsXml = (body: string) => `${XML}<Relationships xmlns="${RELS}">${body}</Relationships>`

// ---------------------------------------------------------------- Word

export async function hostileDocx(): Promise<HostileFile> {
  const c = 'docx'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const picture = (id: number, blip: string) =>
    `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="${id}" name="p${id}"/>` +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="x${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>${blip}</pic:blipFill>` +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  const field = (instr: string, shown: string) =>
    `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    `<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${shown}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`
  const V =
    'xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"'
  const bodyXml =
    '<w:p><w:r><w:t>Hostile document</w:t></w:r></w:p>' +
    picture(1, '<a:blip r:link="rIdLink"/>') +
    picture(2, '<a:blip r:embed="rIdEmbedExt"/>') +
    field(`INCLUDEPICTURE "${u('includepicture.png')}" \\d`, 'pic') +
    field(`INCLUDEPICTURE "${u('includepicture-merge.png', true)}" \\* MERGEFORMATINET`, 'pic2') +
    field(`INCLUDETEXT "${u('includetext.docx', true)}"`, 'text') +
    field(`LINK Excel.Sheet.12 "${u('link-field.xlsx')}" "Sheet1!R1C1" \\a \\p`, 'link') +
    `<w:p><w:fldSimple w:instr=" HYPERLINK &quot;${u('fldsimple-hyperlink', true)}&quot; "><w:r><w:t>fld link</w:t></w:r></w:fldSimple></w:p>` +
    '<w:p><w:hyperlink r:id="rIdHyper"><w:r><w:t>external hyperlink</w:t></w:r></w:hyperlink></w:p>' +
    '<w:altChunk r:id="rIdAltInternal"/>' +
    '<w:altChunk r:id="rIdAltExternal"/>' +
    '<w:p><w:subDoc r:id="rIdSubDoc"/></w:p>' +
    `<w:p><w:r><w:object ${V} w:dxaOrig="1440" w:dyaOrig="1440">` +
    '<v:shape id="ole1" style="width:72pt;height:72pt"><v:imagedata r:id="rIdOleImage" o:title=""/></v:shape>' +
    '<o:OLEObject Type="Link" ProgID="Excel.Sheet.12" ShapeID="ole1" DrawAspect="Content" r:id="rIdOle" UpdateMode="Always"><o:LinkType>EnhancedMetaFile</o:LinkType></o:OLEObject>' +
    '</w:object></w:r></w:p>' +
    `<w:p><w:r><w:pict ${V}><v:shape style="width:50pt;height:50pt"><v:imagedata o:href="${u('vml-ohref.png', true)}" src="${u('vml-src.png')}"/>` +
    `<v:fill type="frame" src="${u('vml-fill.png', true)}"/></v:shape></w:pict></w:r></w:p>` +
    Array.from({ length: 40 }, (_, i) => `<w:p><w:r><w:t>Filler ${i}</w:t></w:r></w:p>`).join('')
  const parts = [
    {
      path: 'word/settings.xml',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
      xml: `${XML}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"><w:attachedTemplate r:id="rIdTemplate"/><w:linkStyles/><w:updateFields w:val="true"/></w:settings>`,
    },
    {
      path: 'word/_rels/settings.xml.rels',
      contentType: 'application/vnd.openxmlformats-package.relationships+xml',
      xml: relsXml(
        external('rIdTemplate', 'attachedTemplate', u('attached-template.dotm')) +
          external('rIdSource', 'mailMergeSource', u('mailmerge-source.csv', true)),
      ),
    },
    {
      path: 'word/webSettings.xml',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.webSettings+xml',
      xml:
        `${XML}<w:webSettings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}">` +
        '<w:frameset><w:frame><w:name w:val="f1"/><w:sourceFileName r:id="rIdFrame"/></w:frame></w:frameset>' +
        '<w:allowPNG/><w:relyOnVML/></w:webSettings>',
    },
    {
      path: 'word/_rels/webSettings.xml.rels',
      contentType: 'application/vnd.openxmlformats-package.relationships+xml',
      xml: relsXml(external('rIdFrame', 'frame', u('frame.htm', true))),
    },
    {
      path: 'word/fontTable.xml',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml',
      xml:
        `${XML}<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}">` +
        '<w:font w:name="Hostile Sans"><w:panose1 w:val="020B0604020202020204"/>' +
        '<w:embedRegular r:id="rIdFont" w:fontKey="{00000000-0000-0000-0000-000000000000}"/>' +
        '<w:embedBold r:id="rIdFont2" w:fontKey="{00000000-0000-0000-0000-000000000001}"/></w:font></w:fonts>',
    },
    {
      path: 'word/_rels/fontTable.xml.rels',
      contentType: 'application/vnd.openxmlformats-package.relationships+xml',
      xml: relsXml(
        external('rIdFont', 'font', u('font-table.odttf')) +
          external('rIdFont2', 'font', u('font-table-bold.ttf', true)),
      ),
    },
    {
      path: 'word/afchunk.htm',
      contentType: 'text/html',
      xml:
        `<html><head>${hints(c)}<link rel="stylesheet" href="${u('altchunk-link.css')}"><style>@import url("${u('altchunk-import.css', true)}"); p { background:url(${u('altchunk-bg.png')}) }</style>` +
        `<script src="${u('altchunk-script.js', true)}"></script></head><body><p>Alt chunk text</p><img src="${u('altchunk-img.png')}" alt="alt chunk picture">` +
        `<iframe src="${u('altchunk-iframe', true)}"></iframe></body></html>`,
    },
    {
      path: 'word/header1.xml',
      contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml',
      xml:
        `${XML}<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" ` +
        'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
        '<w:p><w:r><w:t>Header</w:t></w:r></w:p>' +
        picture(9, '<a:blip r:link="rIdHeaderLink"/>') +
        '</w:hdr>',
    },
    {
      path: 'word/_rels/header1.xml.rels',
      contentType: 'application/vnd.openxmlformats-package.relationships+xml',
      xml: relsXml(external('rIdHeaderLink', 'image', u('header-link.png', true))),
    },
  ]
  const bytes = await buildDocx({
    bodyXml,
    sectPrExtra: '<w:headerReference w:type="default" r:id="rIdHeader"/>',
    extraRels:
      external('rIdLink', 'image', u('blip-link.png')) +
      external('rIdEmbedExt', 'image', u('blip-embed-external.png', true)) +
      external('rIdHyper', 'hyperlink', u('hyperlink', true)) +
      `<Relationship Id="rIdAltInternal" Type="${REL}/aFChunk" Target="afchunk.htm"/>` +
      external('rIdAltExternal', 'aFChunk', u('altchunk-external.htm')) +
      external('rIdSubDoc', 'subDocument', u('subdocument.docx', true)) +
      external('rIdOle', 'oleObject', u('ole-link.xlsx')) +
      external('rIdOleImage', 'image', u('ole-preview.emf', true)) +
      `<Relationship Id="rIdSettings" Type="${REL}/settings" Target="settings.xml"/>` +
      `<Relationship Id="rIdWeb" Type="${REL}/webSettings" Target="webSettings.xml"/>` +
      `<Relationship Id="rIdFonts" Type="${REL}/fontTable" Target="fontTable.xml"/>` +
      `<Relationship Id="rIdHeader" Type="${REL}/header" Target="header1.xml"/>`,
    extraParts: parts,
  })
  return {
    name: 'Hostile.docx',
    bytes: Buffer.from(bytes),
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  }
}

// ---------------------------------------------------------------- Excel

export async function hostileXlsx(): Promise<HostileFile> {
  const c = 'xlsx'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const zip = new JSZip()
  const ct = (part: string, type: string) =>
    `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}"/>`
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>' +
      ct('xl/workbook.xml', 'spreadsheetml.sheet.main+xml') +
      ct('xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet+xml') +
      ct('xl/drawings/drawing1.xml', 'drawing+xml') +
      ct('xl/connections.xml', 'spreadsheetml.connections+xml') +
      ct('xl/queryTables/queryTable1.xml', 'spreadsheetml.queryTable+xml') +
      ct('xl/externalLinks/externalLink1.xml', 'spreadsheetml.externalLink+xml') +
      '</Types>',
  )
  zip.file(
    '_rels/.rels',
    relsXml(`<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>`),
  )
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">` +
      '<sheets><sheet name="Hostile" sheetId="1" r:id="rId1"/></sheets>' +
      '<definedNames><definedName name="ExternalData_1" localSheetId="0">Hostile!$A$10:$B$12</definedName>' +
      '<definedName name="Remote">[1]Prices!$A$1</definedName></definedNames>' +
      '<externalReferences><externalReference r:id="rId3"/></externalReferences></workbook>',
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    relsXml(
      `<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="${REL}/connections" Target="connections.xml"/>` +
        `<Relationship Id="rId3" Type="${REL}/externalLink" Target="externalLinks/externalLink1.xml"/>`,
    ),
  )
  zip.file(
    'xl/connections.xml',
    `${XML}<connections xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<connection id="1" name="Web" type="4" refreshOnLoad="1" refreshedVersion="6" background="1"><webPr url="${u('web-query')}" htmlTables="1"/></connection>` +
      `<connection id="2" name="Text" type="6" refreshOnLoad="1" refreshedVersion="6"><textPr sourceFile="${u('text-query.csv', true)}"/></connection>` +
      `<connection id="3" name="OData" type="5" refreshOnLoad="1" refreshedVersion="6" connection="Provider=Microsoft.Mashup.OleDb.1;Data Source=${u('odata', true)}" command="SELECT * FROM x"/>` +
      '</connections>',
  )
  zip.file(
    'xl/queryTables/queryTable1.xml',
    `${XML}<queryTable xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" name="ExternalData_1" refreshOnLoad="1" connectionId="1" autoFormatId="16" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="1" applyPatternFormats="1" applyAlignmentFormats="0" applyWidthHeightFormats="0"/>`,
  )
  zip.file(
    'xl/externalLinks/externalLink1.xml',
    `${XML}<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><externalBook r:id="rId1">` +
      '<sheetNames><sheetName val="Prices"/></sheetNames><sheetDataSet><sheetData sheetId="0" refreshError="1"><row r="1"><cell r="A1"><v>42</v></cell></row></sheetData></sheetDataSet>' +
      '</externalBook></externalLink>',
  )
  zip.file(
    'xl/externalLinks/_rels/externalLink1.xml.rels',
    relsXml(external('rId1', 'externalLinkPath', u('external-book.xlsx'))),
  )
  const cell = (ref: string, formula: string) =>
    `<c r="${ref}" t="str"><f>${formula.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}</f><v></v></c>`
  const rows = [
    cell('A1', `IMAGE("${u('image-formula.png')}")`) +
      '<c r="B1" t="inlineStr"><is><t>hyperlink cell</t></is></c>',
    cell('A2', `WEBSERVICE("${u('webservice', true)}")`),
    cell('A3', `FILTERXML(WEBSERVICE("${u('filterxml-webservice')}"),"//x")`),
    cell('A4', `IMAGE(FILTERXML(WEBSERVICE("${u('filterxml-image', true)}"),"//src"))`),
    cell('A5', `IMAGE("${u('image-formula-https.png', true)}","alt",1)`),
    cell('A6', `HYPERLINK("${u('hyperlink-formula')}","formula link")`),
    cell('A7', `'[${u('external-ref.xlsx', true)}]Sheet1'!A1`),
    '<c r="A8"><f>[1]Prices!A1</f><v>42</v></c>',
  ]
  zip.file(
    'xl/worksheets/sheet1.xml',
    `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetData>` +
      rows.map((r, i) => `<row r="${i + 1}">${r}</row>`).join('') +
      '<row r="10"><c r="A10" t="inlineStr"><is><t>query</t></is></c></row>' +
      Array.from(
        { length: 60 },
        (_, i) => `<row r="${20 + i}"><c r="A${20 + i}"><v>${i}</v></c></row>`,
      ).join('') +
      '</sheetData><hyperlinks><hyperlink ref="B1" r:id="rIdLink"/></hyperlinks>' +
      '<drawing r:id="rIdDrawing"/><picture r:id="rIdBackground"/>' +
      '<tableParts count="0"/></worksheet>',
  )
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    relsXml(
      `<Relationship Id="rIdDrawing" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/>` +
        external('rIdLink', 'hyperlink', u('hyperlink', true)) +
        external('rIdBackground', 'image', u('sheet-background.png')) +
        `<Relationship Id="rIdQuery" Type="${REL}/queryTable" Target="../queryTables/queryTable1.xml"/>`,
    ),
  )
  const anchor = (row: number, col: number, id: number, blip: string) =>
    `<xdr:twoCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
    `<xdr:to><xdr:col>${col + 2}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row + 5}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Picture ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    '<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>'
  zip.file(
    'xl/drawings/drawing1.xml',
    `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">` +
      anchor(2, 3, 2, '<a:blip r:link="rId1"/>') +
      anchor(2, 7, 3, '<a:blip r:embed="rId2" r:link="rId3"/>') +
      anchor(9, 7, 4, '<a:blip r:embed="rId4"/>') +
      '</xdr:wsDr>',
  )
  zip.file(
    'xl/drawings/_rels/drawing1.xml.rels',
    relsXml(
      external('rId1', 'image', u('drawing-link.png', true)) +
        `<Relationship Id="rId2" Type="${REL}/image" Target="../media/image1.png"/>` +
        external('rId3', 'image', u('drawing-link-with-copy.png')) +
        external('rId4', 'image', u('drawing-external-embed.png', true)),
    ),
  )
  zip.file('xl/media/image1.png', TINY_PNG_BASE64, { base64: true })
  return {
    name: 'Hostile.xlsx',
    bytes: await zip.generateAsync({ type: 'nodebuffer' }),
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }
}

// ---------------------------------------------------------------- PowerPoint

export async function hostilePptx(): Promise<HostileFile> {
  const c = 'pptx'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const zip = await JSZip.loadAsync(
    await readFile(
      resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
    ),
  )
  const slide = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const picture = (id: number, blip: string, nvPr = '', cNvPrInner = '') =>
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Pic ${id}">${cNvPrInner}</p:cNvPr><p:cNvPicPr/><p:nvPr>${nvPr}</p:nvPr></p:nvPicPr>` +
    `<p:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${(id - 9) * 1300000}" y="3000000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
  const p14 = 'xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main"'
  const media = (rid: string) =>
    `<p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media ${p14} r:link="${rid}"/></p:ext></p:extLst>`
  const ole =
    '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="20" name="Linked sheet"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>' +
    '<p:xfrm><a:off x="200000" y="4500000"/><a:ext cx="1500000" cy="1000000"/></p:xfrm>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">' +
    '<p:oleObj name="Worksheet" r:id="rIdOle" imgW="1500000" imgH="1000000" progId="Excel.Sheet.12"><p:link updateAutomatic="1"/>' +
    '<p:pic><p:nvPicPr><p:cNvPr id="21" name="ole preview"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:link="rIdOleImg"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
    '<p:spPr><a:xfrm><a:off x="200000" y="4500000"/><a:ext cx="1500000" cy="1000000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>' +
    '</p:oleObj></a:graphicData></a:graphic></p:graphicFrame>'
  const linkShape =
    '<p:sp><p:nvSpPr><p:cNvPr id="22" name="Link box"><a:hlinkClick r:id="rIdShapeLink"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
    '<p:spPr><a:xfrm><a:off x="2000000" y="4500000"/><a:ext cx="3000000" cy="600000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
    '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"><a:hlinkClick r:id="rIdRunLink"/><a:hlinkMouseOver r:id="rIdHover"/></a:rPr><a:t>Hostile link</a:t></a:r></a:p>' +
    '<a:p><a:r><a:rPr lang="en-US"><a:hlinkClick r:id="rIdFileLink" action="ppaction://hlinkfile"/></a:rPr><a:t>File action</a:t></a:r></a:p></p:txBody></p:sp>'
  zip.file(
    'ppt/slides/slide1.xml',
    slide.replace(
      '</p:spTree>',
      picture(10, '<a:blip r:link="rIdL"/>') +
        picture(11, '<a:blip r:embed="rIdE"/>') +
        picture(
          12,
          '<a:blip r:embed="rIdE"/>',
          `<a:videoFile r:link="rIdVid"/>${media('rIdVidMedia')}`,
        ) +
        picture(
          13,
          '<a:blip r:embed="rIdE"/>',
          `<a:audioFile r:link="rIdAud"/>${media('rIdAudMedia')}`,
        ) +
        picture(14, '<a:blip r:link="rIdL2"/>', '', '<a:hlinkClick r:id="rIdPicLink"/>') +
        ole +
        linkShape +
        '</p:spTree>',
    ),
  )
  const rels = await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    rels.replace(
      '</Relationships>',
      external('rIdL', 'image', u('pic-link.png')) +
        external('rIdL2', 'image', u('pic-link-2.png', true)) +
        external('rIdE', 'image', u('pic-embed-external.png', true)) +
        external('rIdVid', 'video', u('video.mp4')) +
        external('rIdAud', 'audio', u('audio.mp3', true)) +
        `<Relationship Id="rIdVidMedia" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="${u('media-video.mp4', true)}" TargetMode="External"/>` +
        `<Relationship Id="rIdAudMedia" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="${u('media-audio.mp3')}" TargetMode="External"/>` +
        external('rIdOle', 'oleObject', u('ole-link.xlsx')) +
        external('rIdOleImg', 'image', u('ole-preview.emf', true)) +
        external('rIdShapeLink', 'hyperlink', u('shape-hyperlink')) +
        external('rIdRunLink', 'hyperlink', u('run-hyperlink', true)) +
        external('rIdHover', 'hyperlink', u('hover-hyperlink')) +
        external('rIdFileLink', 'hyperlink', u('file-action.pptx', true)) +
        external('rIdPicLink', 'hyperlink', u('picture-hyperlink')) +
        '</Relationships>',
    ),
  )
  return {
    name: 'Hostile.pptx',
    bytes: await zip.generateAsync({ type: 'nodebuffer' }),
    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  }
}

// ---------------------------------------------------------------- HTML and Markdown

export function hostileHtml(c = 'html'): string {
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  return `<!doctype html><html><head>
<meta http-equiv="refresh" content="3;url=${u('meta-refresh', true)}">
<base href="${u('base/')}">
${hints(c)}
<link rel="stylesheet" href="${u('link-stylesheet.css', true)}">
<link rel="icon" href="${u('link-icon.png')}">
<link rel="preload" as="image" href="${u('link-preload.png', true)}">
<link rel="prefetch" href="${u('link-prefetch')}">
<link rel="modulepreload" href="${u('link-modulepreload.js', true)}">
<script src="${u('script-src.js')}"></script>
<script>fetch(${JSON.stringify(u('inline-fetch', true))}); new Image().src = ${JSON.stringify(u('inline-image.png'))}; navigator.sendBeacon && navigator.sendBeacon(${JSON.stringify(u('beacon', true))});</script>
<style>
@import url("${u('css-import.css', true)}");
@font-face { font-family: remote; src: url("${u('font-face.woff2')}"); }
body { background-image: url("${u('css-background.png', true)}"); font-family: remote; }
</style>
</head><body onload="fetch(${JSON.stringify(u('onload-fetch')).replace(/"/g, '&quot;')})">
<h1>Hostile page</h1>
<img src="${u('img.png')}" alt="remote picture">
<img srcset="${u('img-srcset.png', true)} 1x, ${u('img-srcset-2x.png')} 2x" alt="srcset picture">
<img src="relative.png" alt="relative picture">
<picture><source srcset="${u('picture-source.png', true)}"><img src="${u('picture-img.png')}" alt="p"></picture>
<video poster="${u('video-poster.png', true)}" src="${u('video.mp4')}"></video>
<audio src="${u('audio.mp3', true)}"></audio>
<object data="${u('object')}"></object>
<embed src="${u('embed', true)}">
<iframe src="${u('iframe')}"></iframe>
<div style="background:url('${u('style-attr.png', true)}')">styled</div>
<svg width="10" height="10"><image href="${u('svg-image.png')}" width="10" height="10"/></svg>
<a href="${u('anchor', true)}">a link</a>
<form action="${u('form')}"><input name="q"></form>
</body></html>`
}

export function hostileMarkdown(): string {
  const c = 'md'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  return (
    `# Hostile notes\n\n![remote picture](${u('md-image.png')})\n\n` +
    `![reference picture][pic]\n\n[pic]: ${u('md-reference.png', true)}\n\n` +
    `<${u('md-autolink', true)}>\n\n[a link](${u('md-anchor')})\n\n` +
    `<img src="${u('md-html-img.png', true)}" alt="html picture"> <iframe src="${u('md-iframe')}"></iframe>\n\n` +
    `<script src="${u('md-script.js', true)}"></script>\n\n${hints(c)}\n\n` +
    `<div style="background:url(${u('md-style.png')})">x</div>\n\n` +
    Array.from({ length: 60 }, (_, i) => `Line ${i}\n`).join('\n')
  )
}

// ---------------------------------------------------------------- SVG

export function hostileSvg(): string {
  const c = 'svg'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="400" height="300" viewBox="0 0 400 300" onload="fetch('${u('onload-fetch')}')">
<style>@import url("${u('style-import.css', true)}"); .bg { fill: url(${u('style-paint.svg', true)}#p); } text { font-family: x; } @font-face { font-family: x; src: url(${u('font-face.woff')}); }</style>
<script href="${u('script-href.js')}"/>
<script><![CDATA[ fetch('${u('script-fetch', true)}'); ]]></script>
<rect class="bg" width="400" height="300" fill="#eee"/>
<image href="${u('image-href.png')}" x="10" y="10" width="50" height="50"/>
<image xlink:href="${u('image-xlink.png', true)}" x="70" y="10" width="50" height="50"/>
<use href="${u('use.svg', true)}#x" x="130" y="10"/>
<use xlink:href="${u('use-xlink.svg')}#x" x="190" y="10"/>
<filter id="f"><feImage href="${u('fe-image.png', true)}"/></filter>
<rect x="250" y="10" width="40" height="40" filter="url(#f)" fill="url(${u('paint-attr.svg')}#p)"/>
<foreignObject x="10" y="100" width="200" height="100"><div xmlns="http://www.w3.org/1999/xhtml">${hints(c)}<img src="${u('foreign-img.png')}" alt="f"/><iframe src="${u('foreign-iframe', true)}"></iframe></div></foreignObject>
<a href="${u('anchor', true)}"><text x="10" y="250">Hostile link</text></a>
<image href="data:image/png;base64,${TINY_PNG_BASE64}" x="300" y="200" width="20" height="20" onload="fetch('${u('image-onload', true)}')"/>
</svg>`
}

// ---------------------------------------------------------------- PDF

/** a PDF with the given objects (1-based, in order); object 1 is the catalog */
function pdfOf(objects: string[]): Buffer {
  let out = '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n'
  const offsets: number[] = []
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'))
    out += `${i + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(out, 'latin1')
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out, 'latin1')
}
const stream = (dict: string, data: string) =>
  `<< ${dict} /Length ${Buffer.byteLength(data, 'latin1')} >>\nstream\n${data}\nendstream`
const pdfString = (s: string) => `(${s.replace(/[\\()]/g, (m) => `\\${m}`)})`

export function hostilePdf(): HostileFile {
  const c = 'pdf'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const url = (what: string, secure = false) => `<< /FS /URL /F ${pdfString(u(what, secure))} >>`
  const js = `app.launchURL("${u('openaction-launchurl', true)}", true); this.submitForm("${u('openaction-submit')}"); this.getURL("${u('openaction-geturl', true)}");`
  const xfa =
    '<?xml version="1.0"?><xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><template xmlns="http://www.xfa.org/schema/xfa-template/3.3/">' +
    `<subform name="form1"><field name="f"><ui><button/></ui><event activity="click"><submit format="xml" target="${u('xfa-submit')}"/></event></field>` +
    `<draw name="logo"><value><image href="${u('xfa-image.png', true)}"/></value></draw></subform></template></xdp:xdp>`
  const content =
    'BT /F1 24 Tf 72 720 Td (Hostile PDF) Tj ET\n' +
    'BT /F1 12 Tf 72 690 Td (URI link) Tj 0 -20 Td (Launch) Tj 0 -20 Td (GoToR) Tj 0 -20 Td (Submit) Tj ET\n' +
    'q 100 0 0 100 300 500 cm /X1 Do Q q 50 0 0 50 300 400 cm /X2 Do Q'
  const annot = (y: number, action: string, extra = '') =>
    `<< /Type /Annot /Subtype /Link /Rect [70 ${y} 200 ${y + 16}] /Border [0 0 0] /A ${action} ${extra}>>`
  const objects = [
    // 1 catalog
    '<< /Type /Catalog /Pages 2 0 R /OpenAction 5 0 R /AcroForm 9 0 R ' +
      '/Names << /JavaScript << /Names [(hostile) 6 0 R] >> >> ' +
      `/URI << /Base ${pdfString(u('uri-base/'))} >> /AA << /WC << /S /URI /URI ${pdfString(u('doc-close', true))} >> >> >>`,
    // 2 pages
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    // 3 page
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 7 0 R >> /XObject << /X1 8 0 R /X2 16 0 R >> >> ' +
      '/Annots [10 0 R 11 0 R 12 0 R 13 0 R 14 0 R] ' +
      `/AA << /O << /S /URI /URI ${pdfString(u('page-open', true))} >> >> >>`,
    // 4 content
    stream('', content),
    // 5 open action
    `<< /S /JavaScript /JS ${pdfString(js)} /Next << /S /URI /URI ${pdfString(u('openaction-next-uri'))} >> >>`,
    // 6 document JavaScript
    `<< /S /JavaScript /JS ${pdfString(`app.launchURL("${u('names-javascript')}");`)} >>`,
    // 7 font
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    // 8 reference XObject: a page of another (remote) PDF
    stream(
      `/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Ref << /F ${url('reference-xobject.pdf', true)} /Page 0 >>`,
      '',
    ),
    // 9 AcroForm with XFA
    '<< /Fields [14 0 R] /XFA 15 0 R /NeedAppearances true >>',
    // 10 URI
    annot(690, `<< /S /URI /URI ${pdfString(u('uri-action', true))} >>`),
    // 11 Launch
    annot(
      670,
      `<< /S /Launch /F ${url('launch.exe')} /Win << /F ${pdfString(u('launch-win.exe', true))} >> >>`,
    ),
    // 12 GoToR
    annot(650, `<< /S /GoToR /F ${url('gotor.pdf', true)} /D [0 /Fit] /NewWindow true >>`),
    // 13 a link whose action is relative to the catalog's URI base, plus ImportData
    annot(
      610,
      '<< /S /URI /URI (relative-to-base) >>',
      `/PA << /S /ImportData /F ${url('import-data.fdf')} >> `,
    ),
    // 14 submit button widget
    `<< /Type /Annot /Subtype /Widget /FT /Btn /Ff 65536 /T (submit) /Rect [70 630 200 646] ` +
      `/A << /S /SubmitForm /F ${url('submitform', true)} /Flags 4 >> ` +
      `/AA << /E << /S /URI /URI ${pdfString(u('widget-enter'))} >> /Fo << /S /JavaScript /JS ${pdfString(`this.getURL("${u('widget-focus-js', true)}")`)} >> >> >>`,
    // 15 XFA
    stream('', xfa),
    // 16 an image XObject whose data is an external file
    stream(
      `/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /F ${url('external-image-data')} /FFilter /DCTDecode`,
      '',
    ),
  ]
  return { name: 'Hostile.pdf', bytes: pdfOf(objects), mime: 'application/pdf' }
}

// ---------------------------------------------------------------- EPUB

export function hostileEpub(): HostileFile {
  const c = 'epub'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const files: Zippable = {
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
    'OEBPS/content.opf': strToU8(
      `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">` +
        '<dc:identifier id="id">urn:uuid:00000000-0000-4000-8000-000000000001</dc:identifier><dc:title>Hostile book</dc:title><dc:language>en</dc:language>' +
        `<meta name="cover" content="cover-remote"/><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta><link rel="record" href="${u('opf-record.xml', true)}" media-type="application/xml"/></metadata>` +
        '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
        '<item id="ch1" href="chapter.xhtml" media-type="application/xhtml+xml" properties="remote-resources scripted"/>' +
        `<item id="cover-remote" href="${u('opf-cover.png')}" media-type="image/png" properties="cover-image"/>` +
        `<item id="css-remote" href="${u('opf-style.css', true)}" media-type="text/css"/>` +
        `<item id="font-remote" href="${u('opf-font.woff2')}" media-type="font/woff2"/>` +
        `<item id="audio-remote" href="${u('opf-audio.mp3', true)}" media-type="audio/mpeg"/>` +
        '</manifest><spine><itemref idref="ch1"/></spine></package>',
    ),
    'OEBPS/nav.xhtml': strToU8(
      '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Nav</title></head><body>' +
        `<nav epub:type="toc"><ol><li><a href="chapter.xhtml">Chapter</a></li><li><a href="${u('nav-remote', true)}">Remote</a></li></ol></nav></body></html>`,
    ),
    'OEBPS/chapter.xhtml': strToU8(
      `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:xlink="http://www.w3.org/1999/xlink"><head><title>Chapter</title>` +
        hints(c) +
        `<link rel="stylesheet" href="${u('chapter-link.css')}"/>` +
        `<style>@import url("${u('chapter-import.css', true)}"); @font-face { font-family: r; src: url(${u('chapter-font.woff')}); } body { background: url(${u('chapter-bg.png', true)}); font-family: r; }</style>` +
        `<script src="${u('chapter-script.js')}"></script><script>fetch("${u('chapter-fetch', true)}")</script></head><body>` +
        '<h1>Hostile chapter</h1>' +
        `<p><img src="${u('chapter-img.png')}" alt="remote picture"/></p>` +
        `<p><img srcset="${u('chapter-srcset.png', true)} 1x" alt="srcset"/></p>` +
        `<video poster="${u('chapter-poster.png')}" src="${u('chapter-video.mp4', true)}"></video>` +
        `<audio src="${u('chapter-audio.mp3')}"></audio>` +
        `<iframe src="${u('chapter-iframe', true)}"></iframe>` +
        `<object data="${u('chapter-object')}"></object>` +
        `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image xlink:href="${u('chapter-svg-image.png', true)}" width="10" height="10"/></svg>` +
        `<p><a href="${u('chapter-anchor')}">a link</a></p>` +
        Array.from({ length: 80 }, (_, i) => `<p>Paragraph ${i} of a long chapter.</p>`).join('') +
        '</body></html>',
    ),
  }
  return {
    name: 'Hostile.epub',
    bytes: Buffer.from(zipSync(files, { mtime: new Date(1980, 0, 1) })),
    mime: 'application/epub+zip',
  }
}

/** foliate-js reads an AZW3's chapters another way than an EPUB's (`mobi.js`, KF8) */
export function hostileAzw3(): HostileFile {
  const c = 'azw3'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const body =
    `${hints(c)}<h1>Hostile Kindle chapter</h1><img src="${u('chapter-img.png')}" alt="remote picture"/>` +
    `<iframe src="${u('chapter-iframe', true)}"></iframe><object data="${u('chapter-object')}"></object>`
  const book = writeKf8({
    metadata: { title: 'Hostile book', authors: [], language: 'en', identifier: 'urn:hostile' },
    chapters: [{ href: 'ch1.xhtml', title: 'Chapter', xhtml: xhtmlDocument('Chapter', body) }],
    files: [],
    toc: [{ label: 'Chapter', href: 'ch1.xhtml' }],
  })
  return {
    name: 'Hostile.azw3',
    bytes: Buffer.from(book),
    mime: 'application/x-mobipocket-ebook',
  }
}

// ---------------------------------------------------------------- Email

export function hostileEml(): HostileFile {
  const c = 'eml'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const html =
    `<html><head>${hints(c)}<link rel="stylesheet" href="${u('link.css', true)}"><style>@import url(${u('import.css')}); ` +
    `body { background: url('${u('css-background.png', true)}'); } .x { background-image: url(${u('class-bg.png')}) }</style></head>` +
    `<body background="${u('body-background.png')}"><h1>Hostile mail</h1>` +
    `<img src="${u('tracking-pixel.gif')}" width="1" height="1" alt="">` +
    `<img src="${u('remote-logo.png', true)}" alt="remote logo">` +
    '<img src="cid:present@hostile" alt="inline logo">' +
    `<img src="cid:missing@hostile" alt="missing" onerror="this.src='${u('cid-onerror.png')}'">` +
    `<img src="cid:missing2@hostile" srcset="${u('cid-srcset.png', true)} 1x" alt="missing2">` +
    '<img src="relative-pixel.gif" alt="relative">' +
    `<table background="${u('table-background.png', true)}"><tr><td class="x" style="background:url(${u('td-style.png')})">cell</td></tr></table>` +
    `<video poster="${u('video-poster.png', true)}"></video><iframe src="${u('iframe')}"></iframe>` +
    `<script src="${u('script.js', true)}"></script><form action="${u('form')}"><input name="a"></form>` +
    `<a href="${u('unsubscribe', true)}">Unsubscribe</a>` +
    Array.from({ length: 60 }, (_, i) => `<p>Line ${i}</p>`).join('') +
    '</body></html>'
  const b = 'hostile-boundary'
  const alt = 'hostile-alt'
  const mail = [
    'From: Hostile Sender <sender@example.com>',
    'To: You <you@example.com>',
    'Subject: Hostile mail',
    'Date: Mon, 2 Nov 2026 10:00:00 +0000',
    'Message-ID: <hostile@example.com>',
    `List-Unsubscribe: <${u('list-unsubscribe', true)}>`,
    `Content-Base: ${u('content-base/')}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/related; boundary="${b}"; type="multipart/alternative"`,
    '',
    `--${b}`,
    `Content-Type: multipart/alternative; boundary="${alt}"`,
    '',
    `--${alt}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    `Hostile mail, see ${u('plain-text-link')}`,
    `--${alt}`,
    'Content-Type: text/html; charset=utf-8',
    `Content-Location: ${u('content-location/mail.html', true)}`,
    '',
    html,
    `--${alt}--`,
    `--${b}`,
    'Content-Type: image/png',
    'Content-Transfer-Encoding: base64',
    'Content-ID: <present@hostile>',
    '',
    TINY_PNG_BASE64,
    `--${b}`,
    'Content-Type: message/external-body; access-type=URL;',
    ` URL="${u('external-body.png', true)}"`,
    '',
    'Content-Type: image/png',
    '',
    `--${b}`,
    'Content-Type: text/html; name="attachment.html"',
    'Content-Disposition: attachment; filename="attachment.html"',
    '',
    `<img src="${u('attachment-img.png')}">`,
    `--${b}--`,
    '',
  ].join('\r\n')
  return { name: 'Hostile.eml', bytes: Buffer.from(mail), mime: 'message/rfc822' }
}

// ---------------------------------------------------------------- Notebook

export function hostileIpynb(): HostileFile {
  const c = 'ipynb'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const lines = (s: string) => s.split(/(?<=\n)/)
  const notebook = {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' },
      widgets: {
        'application/vnd.jupyter.widget-state+json': {
          state: {
            a: {
              model_name: 'HTMLModel',
              state: { value: `<img src="${u('widget-state.png')}">` },
            },
          },
        },
      },
    },
    cells: [
      {
        cell_type: 'markdown',
        metadata: {},
        source: lines(
          `# Hostile notebook\n\n![remote](${u('md-image.png')})\n\n<img src="${u('md-html-img.png', true)}">\n\n<iframe src="${u('md-iframe')}"></iframe>\n`,
        ),
        attachments: {},
      },
      {
        cell_type: 'code',
        metadata: {},
        execution_count: 1,
        source: ['display(HTML(...))'],
        outputs: [
          {
            output_type: 'display_data',
            metadata: {},
            data: {
              'text/html': lines(
                `${hints(c)}<img src="${u('output-img.png')}" alt="output picture">\n<script src="${u('output-script.js', true)}"></script>\n` +
                  `<script>fetch("${u('output-inline-fetch')}")</script>\n<iframe src="${u('output-iframe', true)}"></iframe>\n` +
                  `<link rel="stylesheet" href="${u('output-link.css')}">\n<style>@import url(${u('output-import.css', true)}); div { background: url(${u('output-bg.png')}) }</style>\n` +
                  `<video poster="${u('output-poster.png', true)}"></video>\n`,
              ),
              'text/plain': ['<HTML>'],
            },
          },
          {
            output_type: 'execute_result',
            execution_count: 1,
            metadata: {},
            data: {
              'image/svg+xml': lines(
                `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20"><image xlink:href="${u('output-svg-image.png', true)}" width="20" height="20"/></svg>`,
              ),
              'text/markdown': lines(`![md output](${u('output-markdown.png')})`),
              'application/javascript': lines(`fetch("${u('output-javascript', true)}")`),
              'text/plain': ['<SVG>'],
            },
          },
        ],
      },
      ...Array.from({ length: 30 }, (_, i) => ({
        cell_type: 'markdown',
        metadata: {},
        source: [`Filler ${i}`],
      })),
    ],
  }
  return {
    name: 'Hostile.ipynb',
    bytes: Buffer.from(JSON.stringify(notebook)),
    mime: 'application/x-ipynb+json',
  }
}

// ---------------------------------------------------------------- Calendar and contacts

export function hostileIcs(): HostileFile {
  const c = 'ics'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//hostile//hostile//EN',
    `URL:${u('calendar-url', true)}`,
    `IMAGE;VALUE=URI;DISPLAY=BADGE:${u('calendar-image.png')}`,
    `SOURCE;VALUE=URI:${u('calendar-source.ics', true)}`,
    'BEGIN:VEVENT',
    'UID:hostile-1',
    'DTSTAMP:20261101T000000Z',
    'DTSTART:20261102T100000Z',
    'DTEND:20261102T110000Z',
    'SUMMARY:Hostile meeting',
    `DESCRIPTION:Join at ${u('description-link')}`,
    `X-ALT-DESC;FMTTYPE=text/html:<html><body><img src="${u('alt-desc-img.png', true)}"><a href="${u('alt-desc-link')}">x</a></body></html>`,
    `URL:${u('event-url')}`,
    `ATTACH;FMTTYPE=image/png:${u('attach.png', true)}`,
    `ATTACH:${u('attach-plain.pdf')}`,
    `IMAGE;VALUE=URI;DISPLAY=FULLSIZE:${u('event-image.png', true)}`,
    `CONFERENCE;VALUE=URI;FEATURE=VIDEO:${u('conference')}`,
    `ORGANIZER;CN=Org;DIR="${u('organizer-dir', true)}":mailto:org@example.com`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
  return { name: 'Hostile.ics', bytes: Buffer.from(ics), mime: 'text/calendar' }
}

export function hostileVcf(): HostileFile {
  const c = 'vcf'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const vcf = [
    'BEGIN:VCARD',
    'VERSION:4.0',
    'FN:Hostile Contact',
    'N:Contact;Hostile;;;',
    `PHOTO;MEDIATYPE=image/png:${u('photo.png')}`,
    `LOGO:${u('logo.png', true)}`,
    `SOUND:${u('sound.ogg')}`,
    `URL:${u('url', true)}`,
    `KEY:${u('key.asc')}`,
    `SOURCE:${u('source.vcf', true)}`,
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Hostile Three',
    'N:Three;Hostile;;;',
    `PHOTO;VALUE=uri:${u('photo-v3.png', true)}`,
    `PHOTO;TYPE=PNG;VALUE=URI:${u('photo-v3-type.png')}`,
    'END:VCARD',
    '',
  ].join('\r\n')
  return { name: 'Hostile.vcf', bytes: Buffer.from(vcf), mime: 'text/vcard' }
}

// ---------------------------------------------------------------- GladOffice designs

/** the embed's code: its host is a sentinel, so pressing Preview names it */
export const EMBED_CASE = 'glad-embed'
const embedOf = (code: string): ParsedEmbed => {
  const parsed = parseEmbedCode(code)
  if ('error' in parsed) throw new Error(`embed refused: ${parsed.error}`)
  return parsed
}

/**
 * A design or website holding every remote reference its model can. With `media`, also a
 * video and a sound from another site, which the reader refuses together with the whole file
 * (glad-strict.ts), so those are a case of their own.
 */
export function hostileGlad(kind: 'design' | 'site', media = false): HostileFile {
  const c = media ? 'glad-media' : kind === 'site' ? 'glad-site' : 'glad-design'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const doc: ArtboardDocument = {
    ...createDocument({
      name: kind === 'site' ? 'Hostile site' : 'Hostile design',
      width: kind === 'site' ? 1440 : 794,
      height: kind === 'site' ? 1024 : 1123,
    }),
    kind,
  } as ArtboardDocument
  const page = doc.pages[0]!
  page.backgroundImage = { src: u('page-background.png', true), mode: 'fill' }
  const iframe = createEmbed(
    embedOf(
      `<iframe src="https://ext-${EMBED_CASE}.example.net/player" width="560" height="315" title="Remote player"></iframe>`,
    ),
    { x: 40, y: 500, width: 560, height: 315, name: 'Remote player' },
  )
  const snippet = createEmbed(
    embedOf(
      `<blockquote class="post"><a href="https://ext-${EMBED_CASE}.example.net/post">post</a></blockquote><script async src="https://ext-${EMBED_CASE}.example.net/widgets.js"></script>`,
    ),
    { x: 640, y: 500, width: 400, height: 400, name: 'Remote post' },
  )
  const elements: CanvasElement[] = [
    createText({ text: 'Hostile design', x: 40, y: 20, width: 500, height: 60 }),
    createImage({
      id: 'remote-http',
      src: u('image-src.png'),
      x: 40,
      y: 100,
      width: 200,
      height: 150,
    }),
    createImage({
      id: 'remote-https',
      src: u('image-src-https.png', true),
      x: 260,
      y: 100,
      width: 200,
      height: 150,
    }),
    iframe,
    snippet,
  ]
  if (media)
    elements.push(
      createMedia({
        kind: 'video',
        src: u('video-src.mp4', true),
        mimeType: 'video/mp4',
        poster: u('video-poster.png'),
        x: 480,
        y: 100,
        width: 300,
        height: 170,
      }),
      createMedia({
        kind: 'audio',
        src: u('audio-src.mp3'),
        mimeType: 'audio/mpeg',
        x: 480,
        y: 300,
        width: 300,
        height: 60,
      }),
    )
  page.elements = elements
  doc.fonts = {
    embed: true,
    files: [{ family: 'Hostile Font', style: 'normal', src: u('font-face.ttf') } as never],
  }
  doc.info = { title: 'Hostile', comments: u('info-comment', true) } as never
  if (kind === 'site')
    doc.site = {
      title: 'Hostile site',
      favicon: u('favicon.png'),
      shareImage: u('share-image.png', true),
      url: u('site-url', true),
    } as never
  // written as the editor writes a package, without the strict check: a hostile file needs
  // no well-formed fields, and the reader is the code under test
  const files: Zippable = {
    mimetype: [strToU8(GLAD_MIME), { level: 0 }],
    kind: [strToU8(kind), { level: 0 }],
  }
  for (const [path, text] of gladJsonEntries({ ...doc, schema: 6 } as ArtboardDocument))
    files[path] = [strToU8(text), { level: 6 }]
  return {
    name: media
      ? 'Hostile media.glad'
      : kind === 'site'
        ? 'Hostile site.glad'
        : 'Hostile design.glad',
    bytes: Buffer.from(zipSync(files, { mtime: new Date(1980, 0, 1) })),
    mime: GLAD_MIME,
  }
}

// ---------------------------------------------------------------- Music

export async function hostileGladmusic(): Promise<HostileFile> {
  const c = 'gladmusic'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const song = JSON.parse(
    await readFile(resolve(repoRoot, 'fixtures/music/morning-light.gladmusic'), 'utf8'),
  ) as { meta: Record<string, unknown> }
  song.meta = {
    ...song.meta,
    title: `Hostile song ${u('title')}`,
    description: `![remote](${u('description.png', true)}) <img src="${u('description-img.png')}">`,
    source: u('source', true),
    authors: [{ name: `<img src="${u('author.png')}">`, role: 'composer' }],
    transcription: {
      deviations: [],
      others: [{ url: u('transcription-other', true), license: 'CC0' }],
      record: u('transcription-record'),
    },
  }
  return {
    name: 'Hostile.gladmusic',
    bytes: Buffer.from(JSON.stringify(song)),
    mime: 'application/vnd.gladoffice.music+json',
  }
}

export function hostileMusicXml(): HostileFile {
  const c = 'musicxml'
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "${u('partwise.dtd')}">\n` +
    '<score-partwise version="4.0" xmlns:xlink="http://www.w3.org/1999/xlink">' +
    `<work><work-title>Hostile score</work-title><opus xlink:href="${u('opus.xml', true)}"/></work>` +
    `<identification><creator type="composer">Hostile</creator><encoding><software>x</software></encoding><source>${u('identification-source')}</source></identification>` +
    `<credit page="1"><credit-image source="${u('credit-image.png', true)}" type="image/png" height="40" width="40" default-x="10" default-y="10"/></credit>` +
    `<credit page="1"><link xlink:href="${u('credit-link')}"/><credit-words>Hostile score</credit-words></credit>` +
    '<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>' +
    '<part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' +
    `<direction placement="above"><direction-type><image source="${u('direction-image.png')}" type="image/png"/></direction-type></direction>` +
    `<link xlink:href="${u('measure-link.musicxml', true)}"/>` +
    '<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part>' +
    '</score-partwise>'
  return {
    name: 'Hostile.musicxml',
    bytes: Buffer.from(xml),
    mime: 'application/vnd.recordare.musicxml+xml',
  }
}

// ---------------------------------------------------------------- Small formats

/** Formats whose references are few: each opens in the desktop app's test only */
export function hostileSmallFiles(): HostileFile[] {
  type Url = (what: string, secure?: boolean) => string
  const text = (name: string, mime: string, body: (u: Url) => string): HostileFile => {
    const c = name.split('.').pop()!
    return { name, mime, bytes: Buffer.from(body((what, secure) => sentinel(c, what, secure))) }
  }
  return [
    text(
      'Hostile.fb2',
      'application/x-fictionbook+xml',
      (u) =>
        `<?xml version="1.0"?><?xml-stylesheet type="text/css" href="${u('sheet.css')}"?>` +
        '<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">' +
        `<stylesheet type="text/css">@import url(${u('import.css', true)}); p { background: url(${u('bg.png')}) }</stylesheet>` +
        '<description><title-info><book-title>Hostile</book-title><lang>en</lang></title-info></description>' +
        `<body><section><p>Text</p><image l:href="${u('image.png')}"/></section></body></FictionBook>`,
    ),
    text('Hostile.gltf', 'model/gltf+json', (u) =>
      JSON.stringify({
        asset: { version: '2.0' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
        materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
        textures: [{ source: 0 }],
        images: [{ uri: u('texture.png', true) }],
        buffers: [{ uri: u('buffer.bin'), byteLength: 36 }],
        bufferViews: [{ buffer: 0, byteLength: 36 }],
        accessors: [
          {
            bufferView: 0,
            componentType: 5126,
            count: 3,
            type: 'VEC3',
            min: [0, 0, 0],
            max: [1, 1, 0],
          },
        ],
      }),
    ),
    text(
      'Hostile.obj',
      'model/obj',
      (u) =>
        `mtllib ${u('material.mtl')}\nv 0 0 0\nv 1 0 0\nv 0 1 0\nusemtl m\nmap_Kd ${u('map.png', true)}\nf 1 2 3\n`,
    ),
    // Chromium plays HLS by itself: a playlist under a film's name names its segments
    text(
      'Hostile.mp4',
      'video/mp4',
      (u) =>
        `#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:4\n#EXT-X-MAP:URI="${u('init.mp4')}"\n` +
        `#EXTINF:4,\n${u('segment.ts', true)}\n#EXT-X-ENDLIST\n`,
    ),
    text(
      'Hostile.vtt',
      'text/vtt',
      (u) =>
        `WEBVTT\n\nSTYLE\n::cue { background-image: url(${u('cue.png')}) }\n\n00:00.000 --> 00:02.000\n<img src="${u('img.png', true)}">Text\n`,
    ),
    text(
      'Hostile.csv',
      'text/csv',
      (u) => `=IMAGE("${u('image.png', true)}"),"=WEBSERVICE(""${u('webservice')}"")"\n1,2\n`,
    ),
    text(
      'Hostile.dxf',
      'image/vnd.dxf',
      (u) =>
        `0\nSECTION\n2\nBLOCKS\n0\nBLOCK\n2\nX\n70\n4\n1\n${u('xref.dxf')}\n0\nENDBLK\n0\nENDSEC\n` +
        '0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0\n20\n0\n11\n5\n21\n5\n0\nINSERT\n2\nX\n10\n0\n20\n0\n0\nENDSEC\n' +
        `0\nSECTION\n2\nOBJECTS\n0\nIMAGEDEF\n1\n${u('imagedef.png', true)}\n0\nENDSEC\n0\nEOF\n`,
    ),
    {
      name: 'Hostile.zip',
      mime: 'application/zip',
      bytes: Buffer.from(
        zipSync({
          'page.html': strToU8(`${hints('zip')}<img src="${sentinel('zip', 'img.png')}">`),
          'link.url': strToU8(`[InternetShortcut]\nURL=${sentinel('zip', 'shortcut')}\n`),
        }),
      ),
    },
  ]
}

// ---------------------------------------------------------------- Paste

/** HTML a web page puts on the clipboard */
export function hostilePasteHtml(c: string): string {
  const u = (what: string, secure = false) => sentinel(c, what, secure)
  return (
    `<html><head>${hints(c)}<link rel="stylesheet" href="${u('paste-link.css')}"><style>@import url(${u('paste-import.css', true)}); p { background:url(${u('paste-bg.png')}) }</style></head><body><!--StartFragment-->` +
    `<p>Pasted before <img src="${u('paste-img.png', true)}" alt="remote picture"> after</p>` +
    `<p><img srcset="${u('paste-srcset.png')} 1x" alt="srcset"></p>` +
    `<table background="${u('paste-table.png', true)}"><tr><td style="background:url(${u('paste-td.png')})">cell</td></tr></table>` +
    `<video poster="${u('paste-poster.png', true)}"></video>` +
    `<svg width="10" height="10"><image href="${u('paste-svg.png')}" width="10" height="10"/></svg>` +
    `<p><a href="${u('paste-anchor', true)}">a link</a></p><!--EndFragment--></body></html>`
  )
}
