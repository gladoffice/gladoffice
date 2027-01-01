// SPDX-License-Identifier: Apache-2.0
// A link in a viewed file (docs/spec/viewers.md): a press opens its address in a new tab and
// asks for nothing else, not its `ping`; an address of another scheme is no link. A local
// server on another port stands in for the web and says what reached it: a ping is not among
// the requests every browser reports to Playwright.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Frame, type Page } from '@playwright/test'
import { writeEpub } from '../../packages/ebook/src/epub-write'
import { sampleBook } from '../../packages/ebook/tests/fixtures'
import { dropFile, fallbackFileApis, withoutHostCsp } from './helpers'

test.use({ serviceWorkers: 'block' })

let server: Server
let remote = ''
let hits: string[] = []

test.beforeAll(async () => {
  server = createServer((request, response) => {
    // a new tab's page also asks for its icon
    if (request.url !== '/favicon.ico') hits.push(`${request.method} ${request.url}`)
    response.setHeader('Content-Type', 'text/html')
    response.end('<title>Elsewhere</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  remote = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))
test.beforeEach(async ({ page, baseURL }) => {
  test.slow()
  hits = []
  await fallbackFileApis(page)
  // the viewer itself keeps to one request, not the host's policy
  await withoutHostCsp(page, baseURL!)
})

const LINKS = () =>
  `<p><a href="${remote}/link" ping="${remote}/ping">To the web</a></p>` +
  '<p><a href="gladoffice-test:run" ping="/ping">To a program</a></p>' +
  '<p><a href="javascript:top.ran=1">To a script</a></p>'

const book = () => {
  const made = sampleBook()
  made.chapters[0]!.xhtml = made.chapters[0]!.xhtml.replace(
    '<h1>Chapter One</h1>',
    `<h1>Chapter One</h1>${LINKS()}`,
  )
  return Buffer.from(writeEpub(made))
}
const mail = () =>
  Buffer.from(
    [
      'From: Sender <sender@example.com>',
      'Subject: Links',
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=utf-8',
      '',
      `<html><body>${LINKS()}</body></html>`,
      '',
    ].join('\r\n'),
  )
const notebook = () =>
  Buffer.from(
    JSON.stringify({
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {},
      cells: [{ cell_type: 'markdown', metadata: {}, source: [LINKS()] }],
    }),
  )
const contact = () =>
  Buffer.from(
    [
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:Links',
      `URL:${remote}/link`,
      'URL:gladoffice-test:run',
      'URL:javascript:top.ran=1',
      'END:VCARD',
      '',
    ].join('\r\n'),
  )

/** the frame that shows the file's text: the page itself, or one inside it */
async function frameWith(page: Page, text: string): Promise<Frame> {
  let found: Frame | undefined
  await expect
    .poll(
      async () => {
        for (const frame of page.frames())
          if (await frame.getByText(text).first().isVisible()) found = frame
        return !!found
      },
      { timeout: 120_000 },
    )
    .toBe(true)
  return found!
}

const files: [kind: string, name: string, bytes: () => Buffer, mime: string][] = [
  ['an e-book', 'links.epub', book, 'application/epub+zip'],
  ['an email', 'links.eml', mail, 'message/rfc822'],
  ['a notebook', 'links.ipynb', notebook, 'application/x-ipynb+json'],
  ['a contact', 'links.vcf', contact, 'text/vcard'],
]

for (const [kind, name, bytes, mime] of files)
  test(`a link in ${kind} opens its address in a new tab and asks for nothing else`, async ({
    page,
    context,
  }) => {
    await page.goto('/')
    await dropFile(page, name, bytes(), mime)
    const web = mime === 'text/vcard' ? `${remote}/link` : 'To the web'
    const frame = await frameWith(page, web)
    const address = page.url()

    // other schemes first: whatever they opened would be a tab beside the one expected below
    if (mime !== 'text/vcard')
      for (const other of ['To a program', 'To a script']) await frame.getByText(other).click()
    else await expect(frame.locator('.editor-panel:not([hidden]) dd a')).toHaveCount(1)

    // an e-book's page ignores a link for 100 ms after it was laid out: press until it opens
    // (in WebKit the viewer follows a press up to 300 ms later: a second one opens a second tab)
    await expect(async () => {
      if (context.pages().length > 1) return
      const opened = context.waitForEvent('page', { timeout: 5_000 })
      await Promise.all([opened, frame.getByText(web).click({ timeout: 2_000 })])
    }).toPass({ timeout: 30_000 })
    expect(context.pages()).toHaveLength(2)
    const tab = context.pages()[1]!
    await expect(tab).toHaveURL(`${remote}/link`)
    await expect(tab).toHaveTitle('Elsewhere')
    expect(await tab.evaluate(() => window.opener === null)).toBe(true)
    // a ping leaves with the press; a request of this page's own comes after it
    await tab.evaluate(() => fetch('/after'))
    expect(hits).toEqual(['GET /link', 'GET /after'])
    expect(page.url()).toBe(address)
    expect(await page.evaluate(() => 'ran' in window)).toBe(false)
  })
