// SPDX-License-Identifier: Apache-2.0
// User HTML never reaches another origin (docs/spec/editors.md, Code & Text › Preview and
// HTML to Word; AGENTS.md: no third-party requests at runtime). A local server on another
// port stands in for the web: what it sees, requests and bare connections alike, is the
// truth. Playwright's own request events are not, since Chromium reports requests its CSP
// refused before they left.
import { expect, test, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { dropFile, editor, fallbackFileApis, withoutHostCsp } from './helpers'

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
  // Chromium's save picker would take the export's download
  await fallbackFileApis(page)
  await withoutHostCsp(page, baseURL!)
})

/** Every way a page can ask for something, each URL naming its way. */
const remotePage = (r: string) => `<!doctype html><html><head>
<meta http-equiv="refresh" content="5;url=${r}/meta-refresh">
<base href="${r}/base/">
<link rel="stylesheet" href="${r}/link-stylesheet.css">
<link rel="icon" href="${r}/link-icon.png">
<link rel="preload" as="image" href="${r}/link-preload.png">
<link rel="prefetch" href="${r}/link-prefetch">
<link rel="preconnect" href="${r}/">
<link rel="dns-prefetch" href="${r}/">
<link rel="modulepreload" href="${r}/link-modulepreload.js">
<link rel="manifest" href="${r}/link-manifest.json">
<script src="${r}/script.js"></script>
<style>
@import url("${r}/style-import.css");
@import "${r}/style-import-string.css";
@font-face { font-family: remote; src: url("${r}/font.woff2"); }
body { background-image: url("${r}/style-bg.png"); font-family: remote; cursor: url("${r}/cursor.png"), auto; }
li { list-style-image: url("${r}/list-style.png"); }
.set { background-image: image-set("${r}/image-set.png" 1x); }
.escaped { background-image: u\\72l("${r}/escaped.png"); }
.custom { --pic: u\\72l(${r}/custom-property.png); background-image: var(--pic); }
.fallback { background-image: var(--none, \\75 rl("${r}/var-fallback.png")); }
.split { --pic: u/**/rl(${r}/comment-split.png); background-image: var(--pic); }
@media screen { .media { background: url(${r}/media-rule.png); } }
</style>
</head><body background="${r}/body-background.png">
<h1>Remote page</h1>
<img src="${r}/img.png" alt="remote picture">
<img src="relative.png" alt="relative picture">
<img srcset="${r}/img-srcset.png 1x" alt="s">
<img loading="lazy" src="${r}/img-lazy.png" alt="l">
<picture><source srcset="${r}/picture-source.png"><img src="${r}/picture-img.png" alt="p"></picture>
<input type="image" src="${r}/input-image.png" alt="x">
<video poster="${r}/video-poster.png" src="${r}/video.mp4"></video>
<audio src="${r}/audio.mp3"></audio>
<video><source src="${r}/video-source.mp4"><track src="${r}/track.vtt"></video>
<embed src="${r}/embed">
<object data="${r}/object"></object>
<iframe src="${r}/iframe"></iframe>
<iframe srcdoc="&lt;img src='${r}/nested-srcdoc.png'&gt;"></iframe>
<table background="${r}/table-background.png"><tr><td background="${r}/td-background.png">c</td></tr></table>
<div style="background:url('${r}/style-attr.png')">s</div>
<div class="set escaped media">set</div>
<div class="custom">custom</div><div class="fallback">fallback</div><div class="split">split</div>
<div style="--pic:u\\72l(${r}/style-attr-custom-property.png);background-image:var(--pic)">c</div>
<ul><li>item</li></ul>
<svg width="10" height="10"><image href="${r}/svg-image.png" width="10" height="10"/>
<image xlink:href="${r}/svg-xlink-image.png" width="10" height="10"/><use href="${r}/svg-use.svg#a"/>
<filter id="f"><feImage href="${r}/fe-image.png"/></filter>
<rect width="5" height="5" fill="url(${r}/svg-paint.svg#p)"/>
<rect width="5" height="5" fill="u\\72l(${r}/svg-escaped-paint.svg#p)"/></svg>
<div><template shadowrootmode="open"><img src="${r}/shadow.png" alt="shadow"></template></div>
<a id="away" href="${r}/anchor" ping="${r}/ping">link</a>
<a id="upward" href="${r}/top" target="_top">top</a>
<form action="${r}/form"><button id="send">go</button></form>
</body></html>`

const remoteMarkdown = (r: string) =>
  `# Remote notes\n\n![remote picture](${r}/md-img.png)\n\n` +
  `[a link](${r}/md-anchor)\n\n` +
  `<img srcset="${r}/md-srcset.png 1x" alt="s"> <video poster="${r}/md-poster.png"></video>\n\n` +
  `<link rel="preconnect" href="${r}/"><div style="background:url(${r}/md-style.png)">x</div>\n\n` +
  `<svg><image href="${r}/md-svg-image.png"/></svg>\n`

/** Lets late loads (lazy images, the meta refresh's delay) have their chance. */
const settle = (page: Page) => page.waitForTimeout(6000)

const nothingLeft = () => expect({ hits, connections }).toEqual({ hits: [], connections: 0 })

test('the HTML preview requests nothing from another origin', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'remote.html', Buffer.from(remotePage(remote)), 'text/html')
  const code = await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  await expect(preview.getByRole('heading', { name: 'Remote page' })).toBeVisible()
  // a remote picture keeps its alternative text; a notice says why it is missing
  await expect(preview.getByRole('img', { name: 'remote picture' })).toBeAttached()
  await expect(code.locator('.code-preview-notice')).toHaveText(
    'Content from other sites is not loaded in this preview.',
  )
  // links and forms go nowhere
  await preview.locator('#send').click()
  await preview.locator('#away').click()
  await preview.locator('#upward').click()
  await settle(page)
  await expect(preview.getByRole('heading', { name: 'Remote page' })).toBeVisible()
  expect(page.url()).not.toContain(remote)
  nothingLeft()
})

test('the Markdown preview requests nothing from another origin', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'remote.md', Buffer.from(remoteMarkdown(remote)), 'text/markdown')
  const code = await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  await expect(preview.getByRole('heading', { name: 'Remote notes' })).toBeVisible()
  await expect(preview.getByRole('img', { name: 'remote picture' })).toBeAttached()
  await expect(code.locator('.code-preview-notice')).toBeVisible()
  await preview.getByText('a link').click()
  await settle(page)
  await expect(preview.getByRole('heading', { name: 'Remote notes' })).toBeVisible()
  nothingLeft()
})

test('a mermaid diagram naming a remote picture or url() is not drawn and requests nothing', async ({
  page,
}) => {
  await page.goto('/')
  // Mermaid draws on the app's page, outside the preview frame and its CSP
  const markdown =
    `# Diagrams\n\n` +
    '```mermaid\nflowchart LR\n  A@{ img: "' +
    remote +
    '/mermaid-img.png", label: "pic", pos: "t", h: 60 }\n  A-->B\n```\n\n' +
    '```mermaid\nflowchart LR\n  C-->D\n  style C fill:url(' +
    remote +
    '/mermaid-style.svg#p)\n```\n\n' +
    '```mermaid\nflowchart LR\n  E-->F\n```\n'
  await dropFile(page, 'diagrams.md', Buffer.from(markdown), 'text/markdown')
  const code = await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  // the plain diagram is drawn; the two that load stay source, with the notice
  await expect(preview.locator('img.diagram')).toHaveCount(1, { timeout: 30_000 })
  await expect(preview.locator('code.language-mermaid')).toHaveCount(2)
  await expect(code.locator('.code-preview-notice')).toHaveText(
    'Content from other sites is not loaded in this preview.',
  )
  await settle(page)
  nothingLeft()
})

test('a preview without remote content shows no notice', async ({ page }) => {
  await page.goto('/')
  await dropFile(
    page,
    'local.html',
    Buffer.from('<h1>Local</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="x">'),
    'text/html',
  )
  const code = await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  await expect(preview.getByRole('heading', { name: 'Local' })).toBeVisible()
  await expect(code.locator('.code-preview-notice')).toHaveCount(0)
})

test('Export as Word of an HTML page requests nothing from another origin', async ({ page }) => {
  await page.goto('/')
  await dropFile(page, 'remote.html', Buffer.from(remotePage(remote)), 'text/html')
  const code = await editor(page, 'code')
  // only the conversion counts here: the preview is the first test's
  await code.getByRole('button', { name: 'Preview' }).click()
  await expect(code.locator('.code-preview')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Export as Word…/ }).click()
  expect((await download).suggestedFilename()).toBe('remote.docx')
  await settle(page)
  nothingLeft()
})

test('Markdown edited as a document requests nothing from another origin', async ({ page }) => {
  await page.goto('/')
  // Docs refuses raw HTML in Markdown (docs-markdown-ui.md), so pictures and links only
  const markdown = `# Remote notes\n\n![remote picture](${remote}/md-img.png)\n\n[a link](${remote}/md-anchor)\n`
  await dropFile(page, 'remote.md', Buffer.from(markdown), 'text/markdown')
  await editor(page, 'code')
  await page
    .locator('[data-editor-strip="markdown"]')
    .getByRole('button', { name: 'Edit as a document' })
    .click()
  const docs = await editor(page, 'docs')
  await expect(docs.getByText('Remote notes').first()).toBeVisible()
  await settle(page)
  nothingLeft()
})
