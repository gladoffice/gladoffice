// SPDX-License-Identifier: Apache-2.0
// An opened file or a formula never makes an editor ask another site for anything
// (docs/spec/editors.md: Sheets › Pictures from other sites, Docs › Linked pictures,
// Slides › Opening PowerPoint files; AGENTS.md: no third-party requests at runtime).
// Remove the host's CSP, so a dev server or production preview checks the editors'
// own behaviour. A local server on another port stands in
// for the web and counts requests and bare connections.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { buildDocx, TINY_PNG_BASE64 } from '../../packages/docx-engine/tests/helpers/build-docx'
import { LINKED_PICTURE_PLACEHOLDER } from '../../packages/docx-engine/src/glad/linked-picture'
import {
  dropFile,
  editor,
  fallbackFileApis,
  repoRoot,
  saveDownload,
  withoutHostCsp,
} from './helpers'
import { caretKey } from './helpers/keyboard'

test.use({ serviceWorkers: 'block' })

let server: Server
let remote = ''
let hits: string[] = []
let connections = 0

test.beforeAll(async () => {
  server = createServer((request, response) => {
    hits.push(request.url ?? '')
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    response.setHeader('Access-Control-Allow-Origin', '*')
    if (/\.png$/.test(request.url ?? '')) {
      response.setHeader('Content-Type', 'image/png')
      response.end(Buffer.from(TINY_PNG_BASE64, 'base64'))
    } else response.end('')
  })
  server.on('connection', () => connections++)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  remote = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))
test.beforeEach(async ({ page, baseURL }) => {
  // opening files compiles editors on the dev server
  test.slow()
  hits = []
  connections = 0
  await fallbackFileApis(page)
  await withoutHostCsp(page, baseURL!)
})

/** Lets late loads have their chance. */
const settle = (page: Page) => page.waitForTimeout(3000)

const nothingLeft = () => expect({ hits, connections }).toEqual({ hits: [], connections: 0 })

/**
 * The editor's page loads whatever it is asked to (the host's CSP is removed), so a clean
 * run means the editor never asked. Clears the counts afterwards.
 */
async function controlLoads(page: Page, frame: FrameLocator) {
  await frame
    .locator('body')
    .evaluate(
      (body, url) => body.appendChild(Object.assign(new Image(), { src: url })),
      `${remote}/control.png`,
    )
  await expect.poll(() => hits).toContain('/control.png')
  await frame
    .locator('body')
    .evaluate((body) => body.querySelector('img[src$="/control.png"]')?.remove())
  await page.waitForTimeout(300)
  hits = []
  connections = 0
}

/** An SVG picture whose own references point elsewhere. */
const svg = (r: string, tag: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20">` +
  `<style>@import url("${r}/${tag}-svg-import.css");</style>` +
  `<image href="${r}/${tag}-svg-image.png" width="10" height="10"/>` +
  `<image xlink:href="${r}/${tag}-svg-xlink.png" width="10" height="10"/>` +
  `<rect width="5" height="5" fill="url(${r}/${tag}-svg-paint.svg#p)"/></svg>`

/**
 * The opened editor. The dev server compiles an editor on its first open, which can take
 * longer than the usual wait.
 */
async function opened(page: Page, kind: 'docs' | 'sheets' | 'slides') {
  await expect(
    page.locator(`.editor-panel:not([hidden]) iframe[data-editor-kind="${kind}"]`),
  ).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 120_000,
  })
  return editor(page, kind)
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships'

// ---------------------------------------------------------------- Sheets

type Univer = { __gladofficeDebug: { univerAPI: any } }

/** The picture a cell draws (after Univer's interceptors), with the formula behind it. */
function cellPicture(frame: FrameLocator, cell: string) {
  return frame.locator('body').evaluate((_, cell) => {
    const sheet = (window as unknown as Univer).__gladofficeDebug.univerAPI
      .getActiveWorkbook()
      .getActiveSheet()
    const range = sheet.getRange(cell)
    const drawings = sheet.getSheet().getCell(range.getRow(), range.getColumn())?.p?.drawings as
      Record<string, { source: string }> | undefined
    const source = drawings ? Object.values(drawings)[0]?.source : undefined
    return { formula: range.getFormula() as string, source: source ?? null }
  }, cell)
}

async function setFormula(frame: FrameLocator, cell: string, formula: string) {
  await frame.locator('body').evaluate(
    (_, { cell, formula }) => {
      ;(window as unknown as Univer).__gladofficeDebug.univerAPI
        .getActiveWorkbook()
        .getActiveSheet()
        .getRange(cell)
        .setValue(formula)
    },
    { cell, formula },
  )
}

const placeholderNote = (source: string | null) =>
  source?.startsWith('data:image/svg+xml')
    ? decodeURIComponent(source.slice(source.indexOf(',') + 1))
    : ''

async function newSheet(page: Page) {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await opened(page, 'sheets')
  await controlLoads(page, frame)
  return frame
}

test('IMAGE() with a picture from another site requests nothing and keeps its formula', async ({
  page,
}) => {
  const frame = await newSheet(page)
  const formula = `=IMAGE("${remote}/typed.png")`
  await setFormula(frame, 'A1', formula)
  await expect
    .poll(async () => placeholderNote((await cellPicture(frame, 'A1')).source))
    .toContain('Remote image not loaded')
  expect((await cellPicture(frame, 'A1')).formula).toBe(formula)
  await settle(page)
  nothingLeft()
})

test('IMAGE() still shows a picture from the file or this site', async ({ page }) => {
  const frame = await newSheet(page)
  let sameOrigin = 0
  await page.route('**/same-origin-picture.png', (route) => {
    sameOrigin++
    return route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(TINY_PNG_BASE64, 'base64'),
    })
  })
  const data = `data:image/png;base64,${TINY_PNG_BASE64}`
  await setFormula(frame, 'A1', `=IMAGE("${data}")`)
  await setFormula(frame, 'A2', '=IMAGE("/same-origin-picture.png")')
  await expect.poll(async () => (await cellPicture(frame, 'A1')).source).toBe(data)
  await expect
    .poll(async () => (await cellPicture(frame, 'A2')).source)
    .toBe('/same-origin-picture.png')
  expect(sameOrigin).toBeGreaterThan(0)
  nothingLeft()
})

/** A workbook with every way a file could point at another site. */
async function remoteWorkbook(r: string, externalEmbed = false): Promise<Buffer> {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="svg" ContentType="image/svg+xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
<Override PartName="/xl/connections.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.connections+xml"/>
<Override PartName="/xl/externalLinks/externalLink1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml"/>
</Types>`,
  )
  zip.file(
    '_rels/.rels',
    `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  zip.file(
    'xl/workbook.xml',
    `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets><sheet name="Remote" sheetId="1" r:id="rId1"/></sheets><externalReferences><externalReference r:id="rId3"/></externalReferences></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `${XML}<Relationships xmlns="${RELS}">
<Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="${REL}/connections" Target="connections.xml"/>
<Relationship Id="rId3" Type="${REL}/externalLink" Target="externalLinks/externalLink1.xml"/>
</Relationships>`,
  )
  // a web query that asks to refresh when the file opens
  zip.file(
    'xl/connections.xml',
    `${XML}<connections xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><connection id="1" name="Web" type="4" refreshOnLoad="1" refreshedVersion="6"><webPr url="${r}/web-query" htmlTables="1"/></connection></connections>`,
  )
  zip.file(
    'xl/externalLinks/externalLink1.xml',
    `${XML}<externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><externalBook r:id="rId1"><sheetNames><sheetName val="S"/></sheetNames></externalBook></externalLink>`,
  )
  zip.file(
    'xl/externalLinks/_rels/externalLink1.xml.rels',
    `${XML}<Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${REL}/externalLinkPath" Target="${r}/external-book.xlsx" TargetMode="External"/></Relationships>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">
<sheetData>
<row r="1"><c r="A1" t="str"><f>IMAGE("${r}/image-formula.png")</f><v></v></c><c r="B1" t="inlineStr"><is><t>link</t></is></c></row>
<row r="2"><c r="A2" t="str"><f>WEBSERVICE("${r}/webservice")</f><v></v></c></row>
</sheetData>
<hyperlinks><hyperlink ref="B1" r:id="rId2"/></hyperlinks>
<drawing r:id="rId1"/>
<picture r:id="rId3"/>
</worksheet>`,
  )
  zip.file(
    'xl/worksheets/_rels/sheet1.xml.rels',
    `${XML}<Relationships xmlns="${RELS}">
<Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/>
<Relationship Id="rId2" Type="${REL}/hyperlink" Target="${r}/hyperlink" TargetMode="External"/>
<Relationship Id="rId3" Type="${REL}/image" Target="${r}/sheet-background.png" TargetMode="External"/>
</Relationships>`,
  )
  const anchor = (row: number, col: number, id: number, blip: string) =>
    `<xdr:twoCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
    `<xdr:to><xdr:col>${col + 2}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row + 5}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Picture ${id}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    '<xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>'
  zip.file(
    'xl/drawings/drawing1.xml',
    `${XML}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">` +
      // linked only; linked with an embedded copy ("insert and link"); an SVG
      anchor(2, 3, 2, '<a:blip r:link="rId1"/>') +
      anchor(2, 7, 3, '<a:blip r:embed="rId2" r:link="rId3"/>') +
      anchor(9, 3, 4, '<a:blip r:embed="rId4"/>') +
      (externalEmbed ? anchor(9, 7, 5, '<a:blip r:embed="rId5"/>') : '') +
      '</xdr:wsDr>',
  )
  zip.file(
    'xl/drawings/_rels/drawing1.xml.rels',
    `${XML}<Relationships xmlns="${RELS}">
<Relationship Id="rId1" Type="${REL}/image" Target="${r}/drawing-link.png" TargetMode="External"/>
<Relationship Id="rId2" Type="${REL}/image" Target="../media/image1.png"/>
<Relationship Id="rId3" Type="${REL}/image" Target="${r}/drawing-link-with-copy.png" TargetMode="External"/>
<Relationship Id="rId4" Type="${REL}/image" Target="../media/s.svg"/>
<Relationship Id="rId5" Type="${REL}/image" Target="${r}/drawing-external-embed.png" TargetMode="External"/>
</Relationships>`,
  )
  zip.file('xl/media/image1.png', TINY_PNG_BASE64, { base64: true })
  zip.file('xl/media/s.svg', svg(r, 'xlsx'))
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('linked workbook pictures show placeholders without requests and survive saving', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const bytes = await remoteWorkbook(remote, true)
  await dropFile(
    page,
    'Linked.xlsx',
    bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  let frame = await opened(page, 'sheets')
  const checkPictures = async () => {
    const placeholders = frame.getByRole('img', { name: 'Remote image not loaded', exact: true })
    await expect(placeholders).toHaveCount(2)
    for (const picture of await placeholders.all()) {
      await expect(picture).toBeVisible()
      expect(placeholderNote(await picture.getAttribute('src'))).toContain(
        'Remote image not loaded',
      )
      await expect
        .poll(() =>
          picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
        )
        .toBe(true)
    }
    await expect(frame.getByRole('img', { name: 'Picture 3', exact: true })).toHaveAttribute(
      'src',
      /^data:image\/png/,
    )
  }
  await checkPictures()
  await settle(page)
  nothingLeft()
  await controlLoads(page, frame)
  await setFormula(frame, 'C1', '7')
  const saved = await saveDownload(page, testInfo, 'linked-saved.xlsx')
  const original = await JSZip.loadAsync(bytes)
  const result = await JSZip.loadAsync(saved.bytes)
  for (const part of ['xl/drawings/drawing1.xml', 'xl/drawings/_rels/drawing1.xml.rels']) {
    expect(await result.file(part)!.async('string')).toBe(
      await original.file(part)!.async('string'),
    )
  }
  await dropFile(
    page,
    'Linked-reopened.xlsx',
    saved.bytes,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  frame = await opened(page, 'sheets')
  await checkPictures()
  await settle(page)
  nothingLeft()
})

test('an opened workbook requests nothing from another origin', async ({ page }, testInfo) => {
  await page.goto('/')
  await dropFile(
    page,
    'Remote.xlsx',
    await remoteWorkbook(remote),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  )
  const frame = await opened(page, 'sheets')
  await expect
    .poll(async () => placeholderNote((await cellPicture(frame, 'A1')).source), {
      timeout: 60_000,
    })
    .toContain('Remote image not loaded')
  // the file's own pictures are drawn
  await expect(frame.locator('img.xlsx-image')).not.toHaveCount(0)
  // hover the hyperlink in B1 (the second column, the first row)
  const grid = frame.locator('canvas[id^="univer-sheet-main-canvas"]')
  for (const x of [130, 160, 190]) await grid.hover({ position: { x, y: 30 } })
  await settle(page)
  nothingLeft()
  await controlLoads(page, frame)
  // the file keeps its formula: an edit elsewhere, then Save As
  await setFormula(frame, 'C1', '7')
  const saved = await saveDownload(page, testInfo, 'remote-saved.xlsx')
  const sheet = await (
    await JSZip.loadAsync(saved.bytes)
  )
    .file('xl/worksheets/sheet1.xml')!
    .async('string')
  expect(sheet).toContain(`IMAGE("${remote}/image-formula.png")`)
  nothingLeft()
})

// ---------------------------------------------------------------- Docs

test('an opened document requests nothing from another origin and keeps its linked pictures', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  const r = remote
  const picture = (blip: string) =>
    '<w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="p"/>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="x"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill>${blip}</pic:blipFill>` +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"/></pic:spPr></pic:pic>' +
    '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  const vml =
    '<w:p><w:r><w:pict><v:shape xmlns:v="urn:schemas-microsoft-com:vml" style="width:50pt;height:50pt">' +
    '<v:imagedata r:id="rIdV"/></v:shape></w:pict></w:r></w:p>'
  const svgBlip =
    '<a:blip r:embed="rIdPng"><a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}">' +
    '<asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rIdSvg"/>' +
    '</a:ext></a:extLst></a:blip>'
  const bodyXml =
    '<w:p><w:r><w:t>Remote document</w:t></w:r></w:p>' +
    picture('<a:blip r:link="rIdL"/>') +
    picture('<a:blip r:embed="rIdE"/>') +
    '<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>' +
    `${picture('<a:blip r:link="rIdL"/>')}${vml}</w:tc></w:tr></w:tbl>` +
    vml +
    `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> INCLUDEPICTURE "${r}/includepicture.png" \\d </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>pic</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>' +
    picture(svgBlip) +
    '<w:p><w:hyperlink r:id="rIdH"><w:r><w:t>a link</w:t></w:r></w:hyperlink></w:p>'
  const external = (id: string, type: string, name: string) =>
    `<Relationship Id="${id}" Type="${REL}/${type}" Target="${r}/${name}" TargetMode="External"/>`
  const bytes = await buildDocx({
    bodyXml,
    extraRels:
      external('rIdL', 'image', 'docx-link.png') +
      external('rIdE', 'image', 'docx-embed.png') +
      external('rIdV', 'image', 'docx-vml.png') +
      external('rIdH', 'hyperlink', 'docx-hyperlink') +
      `<Relationship Id="rIdPng" Type="${REL}/image" Target="media/p.png"/>` +
      `<Relationship Id="rIdSvg" Type="${REL}/image" Target="media/s.svg"/>`,
    binaryParts: [
      {
        path: 'word/media/p.png',
        base64: TINY_PNG_BASE64,
        extension: 'png',
        contentType: 'image/png',
      },
      {
        path: 'word/media/s.svg',
        base64: Buffer.from(svg(r, 'docx')).toString('base64'),
        extension: 'svg',
        contentType: 'image/svg+xml',
      },
    ],
  })
  // the notice closes after 4 s, which the waits of opened() can outlast: watch from the drop
  const [frame] = await Promise.all([
    dropFile(
      page,
      'Remote.docx',
      Buffer.from(bytes),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ).then(() => opened(page, 'docs')),
    expect(
      page
        .frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind="docs"]')
        .locator('.app-toast'),
    ).toHaveText('Linked images are not loaded. Saving keeps the links.', { timeout: 120_000 }),
  ])
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content.getByText('Remote document')).toBeVisible()
  // the linked pictures show the placeholder
  await expect
    .poll(() => content.locator(`img[src="${LINKED_PICTURE_PLACEHOLDER}"]`).count())
    .toBeGreaterThanOrEqual(2)
  await settle(page)
  nothingLeft()
  await controlLoads(page, frame)
  // an edit, then Save As: the links are still links
  await content.getByText('Remote document').click()
  await page.keyboard.press(caretKey('End'))
  await page.keyboard.type(' edited')
  const saved = await saveDownload(page, testInfo, 'remote-saved.docx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const documentXml = await zip.file('word/document.xml')!.async('string')
  expect(documentXml).toContain('Remote document edited')
  expect(documentXml).toContain('r:link="rIdL"')
  const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
  for (const name of ['docx-link.png', 'docx-embed.png', 'docx-vml.png'])
    expect(rels).toContain(`Target="${r}/${name}" TargetMode="External"`)
  nothingLeft()
})

// ---------------------------------------------------------------- Slides

test('an opened presentation requests nothing from another origin', async ({ page }) => {
  await page.goto('/')
  const r = remote
  const zip = await JSZip.loadAsync(
    await readFile(
      resolve(repoRoot, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx'),
    ),
  )
  const slide = await zip.file('ppt/slides/slide1.xml')!.async('string')
  const picture = (id: number, blip: string, nvPr = '') =>
    `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Pic ${id}"/><p:cNvPicPr/><p:nvPr>${nvPr}</p:nvPr></p:nvPicPr>` +
    `<p:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${(id - 9) * 1500000}" y="3000000"/><a:ext cx="1000000" cy="1000000"/></a:xfrm>` +
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
  zip.file(
    'ppt/slides/slide1.xml',
    slide.replace(
      '</p:spTree>',
      picture(10, '<a:blip r:link="rIdL"/>') +
        picture(11, '<a:blip r:embed="rIdE"/>') +
        picture(12, '<a:blip r:embed="rIdE"/>', '<a:videoFile r:link="rIdVid"/>') +
        picture(13, '<a:blip r:embed="rIdE"/>', '<a:audioFile r:link="rIdAud"/>') +
        picture(14, '<a:blip r:embed="rIdSvg"/>') +
        '</p:spTree>',
    ),
  )
  const external = (id: string, type: string, name: string) =>
    `<Relationship Id="${id}" Type="${REL}/${type}" Target="${r}/${name}" TargetMode="External"/>`
  const rels = await zip.file('ppt/slides/_rels/slide1.xml.rels')!.async('string')
  zip.file(
    'ppt/slides/_rels/slide1.xml.rels',
    rels.replace(
      '</Relationships>',
      external('rIdL', 'image', 'pptx-link.png') +
        external('rIdE', 'image', 'pptx-embed.png') +
        external('rIdVid', 'video', 'pptx-video.mp4') +
        external('rIdAud', 'audio', 'pptx-audio.mp3') +
        `<Relationship Id="rIdSvg" Type="${REL}/image" Target="../media/s.svg"/>` +
        '</Relationships>',
    ),
  )
  zip.file('ppt/media/s.svg', svg(r, 'pptx'))
  const types = await zip.file('[Content_Types].xml')!.async('string')
  if (!types.includes('Extension="svg"'))
    zip.file(
      '[Content_Types].xml',
      types.replace('<Default ', '<Default Extension="svg" ContentType="image/svg+xml"/><Default '),
    )
  await dropFile(
    page,
    'Remote.pptx',
    await zip.generateAsync({ type: 'nodebuffer' }),
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  )
  const frame = await opened(page, 'slides')
  await expect(frame.getByText('Q3 Business Review').first()).toBeVisible()
  // the SVG picture is drawn
  await expect(
    frame.locator('[data-artboard-page]:not([data-page-thumb] *) img[src^="data:image/svg"]'),
  ).not.toHaveCount(0)
  await settle(page)
  nothingLeft()
  await controlLoads(page, frame)
})
