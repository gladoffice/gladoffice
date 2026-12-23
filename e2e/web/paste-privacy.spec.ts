// SPDX-License-Identifier: Apache-2.0
// Pasted HTML and Markdown never reach another origin (docs/spec/docs-native-clipboard.md,
// Remote pictures; AGENTS.md: no third-party requests at runtime). Remove the host's
// CSP, so either a dev server or production preview checks the editors' own behaviour.
// A local server on another port stands in for the web and
// counts requests and bare connections. Pastes are real keyboard pastes, so a browser's
// own paste into an editable field is exercised too.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, withoutHostCsp } from './helpers'
import { caretKey } from './helpers/keyboard'
import { api } from './sheets-nightly-helpers'

test.use({ serviceWorkers: 'block' })

let server: Server
let remote = ''
let hits: string[] = []
let connections = 0

test.beforeAll(async () => {
  server = createServer((request, response) => {
    hits.push(request.url ?? '')
    response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    response.end('')
  })
  server.on('connection', () => connections++)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  remote = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))
test.beforeEach(async ({ page, baseURL }) => {
  hits = []
  connections = 0
  synthetic = null
  await fallbackFileApis(page)
  await withoutHostCsp(page, baseURL!)
})

const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=='

/** A web page's worth of remote references, each URL naming its way. */
const remoteHtml = (r: string) => `<html><head><meta charset="utf-8">
<link rel="preconnect" href="${r}/"><link rel="stylesheet" href="${r}/link.css">
<style>@import url("${r}/style-import.css"); p { background-image: url("${r}/style-bg.png") }</style>
</head><body><!--StartFragment-->
<p>Before <img src="${r}/img.png" alt="remote picture"> after</p>
<p><img src="${r}/photos/no-alt.png"></p>
<p><img src="${r}/decorative.png" alt="">decorative</p>
<p><img srcset="${r}/img-srcset.png 1x" alt="srcset picture"></p>
<picture><source srcset="${r}/picture-source.png"><img src="${r}/picture-img.png" alt="p"></picture>
<p><img loading="lazy" src="${r}/img-lazy.png" alt="lazy"></p>
<video poster="${r}/video-poster.png" src="${r}/video.mp4"></video>
<table background="${r}/table-background.png"><tr><td background="${r}/td-background.png">cell</td><td>two</td></tr></table>
<div style="background:url('${r}/style-attr.png')">styled</div>
<svg width="10" height="10"><image href="${r}/svg-image.png" width="10" height="10"/></svg>
<p><a href="${r}/anchor">a link</a></p>
<p><img src="${GIF}" alt="inline picture"> inline</p>
<!--EndFragment--></body></html>`

const remoteMarkdown = (r: string) =>
  `# Pasted notes\n\n![remote picture](${r}/md-img.png)\n\n` +
  `<img srcset="${r}/md-srcset.png 1x" alt="s"> <video poster="${r}/md-poster.png"></video>\n\n` +
  `<div style="background:url(${r}/md-style.png)">x</div>\n\n[a link](${r}/md-anchor)\n`

/** Lets late loads (lazy pictures) have their chance. */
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

/** Whether this browser build's clipboard carries HTML from a copy to a paste. */
let carriesHtml: boolean | undefined

/** Puts `data` on the browser's clipboard by a real copy in another page. */
async function copy(page: Page, data: { html?: string; text: string }): Promise<boolean> {
  const probe = await page.context().newPage()
  try {
    await probe.route('http://clipboard-probe.test/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><p id="a" contenteditable="true">Probe</p>',
      }),
    )
    await probe.goto('http://clipboard-probe.test/')
    await probe.evaluate((data) => {
      document.addEventListener('copy', (event) => {
        event.preventDefault()
        if (data.html) event.clipboardData?.setData('text/html', data.html)
        event.clipboardData?.setData('text/plain', data.text)
      })
      document.addEventListener('paste', (event) => {
        event.preventDefault()
        document.body.dataset.html = event.clipboardData?.getData('text/html') ?? ''
      })
    }, data)
    await probe.locator('#a').click()
    await probe.keyboard.press('ControlOrMeta+a')
    await probe.keyboard.press('ControlOrMeta+c')
    if (data.html && carriesHtml === undefined) {
      await probe.keyboard.press('ControlOrMeta+v')
      await expect(probe.locator('body')).toHaveAttribute('data-html')
      carriesHtml = !!(await probe.locator('body').getAttribute('data-html'))
    }
  } finally {
    await probe.close()
  }
  await page.bringToFront()
  return !data.html || !!carriesHtml
}

/** What `paste` dispatches where the clipboard cannot carry HTML. */
let synthetic: { html: string; text: string } | null = null

/**
 * Copies HTML. Playwright's Linux WebKit keeps only plain text on its clipboard: there a
 * test of the browser's own paste (`native`) is skipped, and others paste an event that
 * carries the HTML, which is all an editor that reads the event sees.
 */
async function copyHtml(page: Page, html: string, text: string, native = false) {
  const carried = await copy(page, { html, text })
  test.skip(!carried && native, 'this browser build drops text/html')
  synthetic = carried ? null : { html, text }
}

async function paste(page: Page, frame?: FrameLocator) {
  if (!synthetic || !frame) return page.keyboard.press('ControlOrMeta+v')
  await frame.locator('body').evaluate((_, data) => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', data.html)
    transfer.setData('text/plain', data.text)
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
    )
  }, synthetic)
}

async function newDocument(
  page: Page,
  bodyXml = '<w:p><w:r><w:t>Paste here</w:t></w:r></w:p><w:p/>',
) {
  await page.goto('/')
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  await dropFile(page, 'Paste.docx', Buffer.from(await buildDocx({ bodyXml })), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toBeVisible()
  await controlLoads(page, frame)
  return { frame, content }
}

/**
 * The document's empty paragraph to paste into, the caret in it. Clicked, not made with End
 * and Enter: an End pressed within about 10 ms of the click did not move the caret, so Enter
 * split "Paste here" at its start and the paste merged into that paragraph (GitHub's runner,
 * and here 3 runs in 5 with the runner's fonts).
 */
async function emptyParagraph(content: ReturnType<FrameLocator['locator']>) {
  const empty = content.locator('p').nth(1)
  await empty.click()
  await expect
    .poll(() => empty.evaluate((p) => p.contains(getSelection()?.anchorNode ?? null)))
    .toBe(true)
}

test('pasting HTML into a document requests nothing from another origin', async ({ page }) => {
  const { frame, content } = await newDocument(page)
  await copyHtml(page, remoteHtml(remote), 'Before after')
  await emptyParagraph(content)
  await paste(page, frame)
  // first: the notice closes itself after 4 s
  await expect(frame.locator('.app-toast')).toHaveText(
    'Images from other sites were pasted as links.',
  )
  await expect(content.getByText('cell')).toBeVisible()
  // a remote picture is a link to it, named by its alternative text or file name
  await expect(content.getByRole('link', { name: 'remote picture' })).toHaveAttribute(
    'href',
    `${remote}/img.png`,
  )
  await expect(content.getByRole('link', { name: 'no-alt.png' })).toHaveAttribute(
    'href',
    `${remote}/photos/no-alt.png`,
  )
  await expect(content.getByRole('link', { name: 'srcset picture' })).toBeVisible()
  await expect(content.locator('a[href$="/decorative.png"]')).toHaveCount(0)
  await expect(content.locator(`img[src="${GIF}"]`)).toHaveCount(1)
  await settle(page)
  nothingLeft()
})

test('pasting Markdown into a document requests nothing from another origin', async ({ page }) => {
  const { content } = await newDocument(page)
  await copy(page, { text: remoteMarkdown(remote) })
  await emptyParagraph(content)
  await paste(page)
  await expect(content.getByRole('heading', { name: 'Pasted notes' })).toBeVisible()
  await expect(content.getByRole('link', { name: 'remote picture' })).toHaveAttribute(
    'href',
    `${remote}/md-img.png`,
  )
  await settle(page)
  nothingLeft()
})

test("pasting into a document's text field requests nothing from another origin", async ({
  page,
}) => {
  const cell = (text: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
  const inner = `<w:tbl><w:tblPr><w:tblW w:w="4000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr>${cell('Inner one')}${cell('Inner two')}</w:tr></w:tbl>`
  const bodyXml =
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid>` +
    `<w:tr><w:tc><w:tcPr><w:tcW w:w="5000" w:type="dxa"/></w:tcPr>${inner}<w:p/></w:tc></w:tr></w:tbl>` +
    '<w:p><w:r><w:t>Paste here</w:t></w:r></w:p>'
  const { content } = await newDocument(page, bodyXml)
  const field = content.locator('.doc-nested-table td[contenteditable="true"]').first()
  await expect(field).toHaveText('Inner one')
  await copyHtml(
    page,
    `<p>Pasted <img src="${remote}/field-img.png" alt="x"><span style="background:url(${remote}/field-style.png)">text</span></p>`,
    'Pasted text',
    true,
  )
  await field.click()
  await page.keyboard.press(caretKey('End'))
  await paste(page)
  // a text field takes the text only
  await expect(field).toContainText('Inner onePasted')
  await expect(field.locator('img, [style*="url"]')).toHaveCount(0)
  await settle(page)
  nothingLeft()
})

async function newSheet(page: Page) {
  await page.goto('/')
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await controlLoads(page, frame)
  const grid = frame.locator('canvas[id^="univer-sheet-main-canvas"]')
  return { frame, grid }
}

/**
 * The cells' text, rich-text cells included (their value reads as ""), and the addresses of
 * the pictures in their rich text.
 */
const sheetCells = (frame: Awaited<ReturnType<typeof newSheet>>['frame']) =>
  frame.locator('body').evaluate(() => {
    type Cell =
      | {
          v?: unknown
          p?: { body?: { dataStream?: string }; drawings?: Record<string, { source?: string }> }
        }
      | null
      | undefined
    type Api = {
      getActiveWorkbook(): {
        getActiveSheet(): { getRange(a: string): { getCellDatas(): Cell[][] } }
      }
    }
    const api = (window as Window & { __gladofficeDebug?: { univerAPI?: Api } }).__gladofficeDebug
      ?.univerAPI
    const cells = (
      api?.getActiveWorkbook().getActiveSheet().getRange('A1:J40').getCellDatas() ?? []
    ).flat()
    return {
      texts: cells
        .map((cell) => cell?.p?.body?.dataStream ?? (cell?.v == null ? '' : String(cell.v)))
        .filter(Boolean),
      pictures: cells.flatMap((cell) =>
        Object.values(cell?.p?.drawings ?? {}).map((drawing) => String(drawing.source)),
      ),
    }
  })
const sheetTexts = async (frame: Awaited<ReturnType<typeof newSheet>>['frame']) =>
  (await sheetCells(frame)).texts

test('pasting HTML into a sheet requests nothing from another origin', async ({ page }) => {
  const { frame, grid } = await newSheet(page)
  await copyHtml(page, remoteHtml(remote), 'Before after')
  await grid.click({ position: { x: 200, y: 120 } })
  await paste(page, frame)
  // the paste landed, a remote picture as its name
  await expect
    .poll(() => sheetTexts(frame))
    .toContainEqual(expect.stringContaining('remote picture'))
  await settle(page)
  nothingLeft()
  if (synthetic) return
  // into a cell being edited, HTML only (with text there, the cell editor pastes the text),
  // and no table: Univer's cell editor drops clipboard HTML that holds one
  await copy(page, { html: remoteHtml(remote).replace(/<table[\s\S]*?<\/table>/, ''), text: '' })
  // an empty cell, alone: Firefox opens no cell editor on a double click inside the pasted
  // range still selected, and the paste goes to the grid instead. Its middle: rows are 20 px
  // high under a 20 px header, and a double click on the selection's border opens no editor
  await grid.click({ position: { x: 200, y: 290 } })
  await grid.dblclick({ position: { x: 200, y: 290 } })
  await expect.poll(() => api(frame, 'return api.getActiveWorkbook().isCellEditing()')).toBe(true)
  await page.keyboard.type('Cell ')
  await paste(page)
  await page.keyboard.press('Enter')
  // the paste reached the cell editor: the cell holds more than the typed text, so a lost
  // focus or a swallowed paste cannot pass for a clean one
  await expect.poll(() => sheetTexts(frame)).toContainEqual(expect.stringMatching(/^Cell \S/))
  // and keeps no picture of another origin to load later, on an export or the next open
  expect(
    (await sheetCells(frame)).pictures.filter((source) => !source.startsWith('data:')),
  ).toEqual([])
  await settle(page)
  nothingLeft()
})

test("pasting HTML into a sheet's text box requests nothing from another origin", async ({
  page,
}) => {
  const { frame, grid } = await newSheet(page)
  await copyHtml(page, remoteHtml(remote), 'Before after', true)
  await grid.click({ position: { x: 200, y: 120 } })
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Text Box', exact: true }).click()
  await frame.locator('.shape-editable').last().dblclick()
  const box = frame.locator('.shape-text-editor')
  await expect(box).toBeFocused()
  await paste(page)
  // a text box takes the text only
  await expect(box).toContainText('Before')
  await expect(box.locator('img, [style*="url"]')).toHaveCount(0)
  await settle(page)
  nothingLeft()
})

test('pasting HTML into a slide requests nothing from another origin', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  await controlLoads(page, frame)
  await copyHtml(page, remoteHtml(remote), 'Before after', true)
  // onto the slide: a new text box
  await frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first().click()
  await paste(page)
  const text = frame
    .locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-type="text"]')
    .filter({ hasText: 'Before' })
  await expect(text).toHaveCount(1)
  // into a text box being edited
  await text.dblclick()
  await page.keyboard.press('ControlOrMeta+End')
  await paste(page)
  await page.keyboard.press('Escape')
  await settle(page)
  nothingLeft()
})
