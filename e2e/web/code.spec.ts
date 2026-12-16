// SPDX-License-Identifier: Apache-2.0
// Code & Text (docs/spec/editors.md): the plain-text editor, its previews and
// the fallback for any text file no other editor claims.
import { expect, test } from '@playwright/test'
import JSZip from 'jszip'
import { readFile, writeFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { dropFile, editor, fallbackFileApis, openFile, saveDownload } from './helpers'

/** the app's origin or its content origin, the port + 10, where the previews' pages are
 * (docs/spec/architecture.md, Outside content) */
function ownSite(app: string, url: string): boolean {
  const { origin, protocol, hostname, port } = new URL(app)
  return url.startsWith(origin) || url.startsWith(`${protocol}//${hostname}:${Number(port) + 10}/`)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a text file opens, edits and saves byte-identically when unchanged', async ({
  page,
}, testInfo) => {
  // A BOM and Windows line endings must survive both paths.
  const original = Buffer.from('﻿line one\r\nline two\r\n', 'utf8')
  const path = testInfo.outputPath('notes.txt')
  await writeFile(path, original)
  await openFile(page, path)
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('line two')
  await expect(code.locator('.code-status')).toContainText('UTF-8 BOM')
  await expect(code.locator('.code-status')).toContainText('CRLF')
  const unchanged = await saveDownload(page, testInfo, 'unchanged.txt')
  expect(unchanged.bytes.equals(original)).toBe(true)
  await code.locator('.cm-line').last().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('line three')
  await expect(code.locator('.code-status')).toContainText('Ln 3, Col 11')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  const edited = await saveDownload(page, testInfo, 'edited.txt')
  expect(edited.bytes.toString('utf8')).toBe('﻿line one\r\nline two\r\nline three')
})

test('markdown preview renders and can be turned off', async ({ page }) => {
  await dropFile(page, 'notes.md', Buffer.from('# Hello preview\n\n*soft*\n'), 'text/markdown')
  const code = await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  await expect(preview.getByRole('heading', { name: 'Hello preview' })).toBeVisible()
  const toggle = code.getByRole('button', { name: 'Preview' })
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(code.locator('.code-preview')).toHaveCount(0)
  await toggle.click()
  await expect(preview.getByRole('heading', { name: 'Hello preview' })).toBeVisible()
})

test('Ctrl+P prints the rendered Markdown, not the app', async ({ page }) => {
  await page.addInitScript(() => {
    // Headless browsers print silently; count the calls instead.
    ;(window as Window & { printed?: number }).printed = 0
    window.print = () => void ((window as Window & { printed?: number }).printed! += 1)
  })
  await page.reload()
  await dropFile(page, 'notes.md', Buffer.from('# Printed heading\n'), 'text/markdown')
  const code = await editor(page, 'code')
  await code.locator('.cm-content').click()
  await page.keyboard.press('ControlOrMeta+p')
  const printed = page.frameLocator('iframe.code-print')
  await expect(printed.getByRole('heading', { name: 'Printed heading' })).toBeAttached()
  expect(await page.evaluate(() => (window as Window & { printed?: number }).printed)).toBe(0)
})

test('markdown formulas render with self-hosted fonts', async ({ page }) => {
  const foreign: string[] = []
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !ownSite(page.url(), request.url()))
      foreign.push(request.url())
  })
  await dropFile(
    page,
    'math.md',
    Buffer.from('Euler: $e^{i\\pi}+1=0$, price $5 and 10$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n'),
    'text/markdown',
  )
  await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  // the preview is drawn again once the formula renderer has loaded: wait for the frame to
  // settle, as Playwright's WebKit can lose a sandboxed frame replaced while it looks inside
  const drawn = () =>
    preview
      .locator('body')
      .innerHTML()
      .catch(() => '')
  await expect
    .poll(async () => {
      const before = await drawn()
      await page.waitForTimeout(1_000)
      return before.includes('katex') && before === (await drawn())
    })
    .toBe(true)
  await expect(preview.locator('.katex').first()).toBeVisible()
  await expect(preview.locator('.katex-display')).toHaveCount(1)
  await expect(preview.locator('body')).toContainText('price $5 and 10$')
  await expect
    .poll(() =>
      preview.locator('body').evaluate(async () => {
        await document.fonts.ready
        return document.fonts.check('16px KaTeX_Main')
      }),
    )
    .toBe(true)
  expect(foreign).toEqual([])
})

test('mermaid diagrams render as images; a broken one shows its error', async ({ page }) => {
  const foreign: string[] = []
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !ownSite(page.url(), request.url()))
      foreign.push(request.url())
  })
  await dropFile(
    page,
    'flow.md',
    Buffer.from(
      '# Flow\n\n```mermaid\ngraph TD\n  A[Start] --> B{Ready?}\n  B -->|Yes| C[Ship]\n```\n\n```mermaid\nnot a diagram ((\n```\n',
    ),
    'text/markdown',
  )
  await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  const image = preview.locator('img.diagram')
  await expect(image).toHaveCount(1, { timeout: 20_000 })
  await expect(image).toHaveAttribute('alt', 'Diagram')
  // The image actually decoded: a real drawing, not a broken icon.
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(50)
  await expect(preview.locator('.diagram-error')).toHaveCount(1)
  expect(foreign).toEqual([])
})

test('wavedrom timing diagrams render as images', async ({ page }) => {
  await dropFile(
    page,
    'timing.md',
    Buffer.from(
      "# Bus\n\n```wavedrom\n{ signal: [ { name: 'clk', wave: 'p.....' }, { name: 'data', wave: 'x.34.x', data: ['a', 'b'] } ] }\n```\n",
    ),
    'text/markdown',
  )
  await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  const image = preview.locator('img.diagram')
  await expect(image).toHaveCount(1, { timeout: 20_000 })
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(50)
})

test('a Markdown file exports as a Word document with editable equations', async ({ page }) => {
  await dropFile(
    page,
    'report.md',
    Buffer.from(
      '# Quarterly report\n\n- first\n- second\n\nInline: $x^2+1$\n\n$$\n\\frac{1}{2}\n$$\n',
    ),
    'text/markdown',
  )
  const code = await editor(page, 'code')
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Export as Word…/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('report.docx')
  const bytes = await readFile(await file.path())
  expect([...bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  expect(xml).toContain('Quarterly report')
  expect(xml).toMatch(/Inline: <\/w:t><\/w:r><m:oMath>/)
  expect(xml).toContain('<m:sSup>')
  expect(xml).toContain('<m:oMathPara')
  expect(xml).toContain('<m:f>')
})

test('markdown diagrams export to Word as SVG pictures with a PNG fallback', async ({ page }) => {
  await dropFile(
    page,
    'flow.md',
    Buffer.from(
      '# Flow\n\n```mermaid\ngraph TD; Start-->Finish\n```\n\n' +
        "```wavedrom\n{ signal: [{ name: 'clk', wave: 'p...' }] }\n```\n\n" +
        '```mermaid\nnot a diagram ((\n```\n',
    ),
    'text/markdown',
  )
  const code = await editor(page, 'code')
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Export as Word…/ }).click()
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()))
  const xml = await zip.file('word/document.xml')!.async('string')
  // two pictures, each a PNG with its SVG as the Office 2016 extension
  expect(xml.match(/<w:drawing>/g)).toHaveLength(2)
  expect(xml.match(/<asvg:svgBlip /g)).toHaveLength(2)
  const media = Object.keys(zip.files).filter((path) => path.startsWith('word/media/'))
  expect(media.filter((path) => path.endsWith('.png'))).toHaveLength(2)
  const svgs = media.filter((path) => path.endsWith('.svg'))
  expect(svgs).toHaveLength(2)
  const drawings = await Promise.all(svgs.map((path) => zip.file(path)!.async('string')))
  expect(drawings.join('')).toContain('Finish')
  expect(drawings.join('')).not.toContain('<script')
  // the fence Mermaid cannot parse stays code
  expect(xml).toContain('not a diagram ((')
})

test('an HTML file exports as a Word document through html2docx, loading nothing', async ({
  page,
}) => {
  // what the conversion frame, on the content origin, asks for (the preview's part:
  // preview-privacy.spec.ts)
  const remote: string[] = []
  page.on('request', (request) => {
    if (
      /\/html2docx\./.test(request.frame().url()) &&
      !ownSite(page.url(), request.url()) &&
      !/^(?:data|blob):/.test(request.url())
    )
      remote.push(request.url())
  })
  const frames: { src: string; sandbox: string | null }[] = []
  page.on('frameattached', (frame) => {
    // a frame gone before it is read is not the converter's, which lives for the conversion
    void (async () => {
      const element = await frame.frameElement()
      const src = (await element.getAttribute('src')) ?? ''
      if (/\/html2docx\./.test(src))
        frames.push({ src, sandbox: await element.getAttribute('sandbox') })
    })().catch(() => {})
  })
  await dropFile(
    page,
    'brochure.html',
    Buffer.from(
      '<!doctype html><html lang="en"><head><style>' +
        '.card{background:#eef;border-left:4px solid #36c;padding:12px}' +
        "body{background-image:url('https://example.com/bg.png')}</style></head><body>" +
        '<h1>Spring brochure</h1><p>Hello <b>world</b>.</p>' +
        '<div class="card"><p>Card text</p></div>' +
        '<table><tr><th>Item</th><th>Price</th></tr><tr><td>Tea</td><td>3</td></tr></table>' +
        // what Word cannot express becomes a picture (html2canvas)
        '<div style="width:100px;height:100px;border-radius:50%;transform:rotate(20deg);' +
        'background:radial-gradient(circle,#f00,#00f);box-shadow:0 4px 12px #0008"></div>' +
        '<img src="https://example.com/pixel.png" alt="remote pixel">' +
        '<script>document.title = "ran"</script></body></html>',
    ),
    'text/html',
  )
  const code = await editor(page, 'code')
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Export as Word…/ }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('brochure.docx')
  const zip = await JSZip.loadAsync(await readFile(await file.path()))
  const xml = await zip.file('word/document.xml')!.async('string')
  expect(xml).toContain('Spring brochure')
  expect(xml).toContain('Card text')
  expect(xml).toContain('<w:tbl>')
  expect(xml).not.toContain('document.title')
  expect(Object.keys(zip.files).some((path) => /^word\/media\/.+\.png$/.test(path))).toBe(true)
  expect(remote).toEqual([])
  // the conversion frame is gone; it was a sandboxed frame of the content origin, which keeps
  // that origin for html2canvas (the named exception, architecture.md, Outside content)
  expect(frames.length).toBeGreaterThan(0)
  for (const frame of frames) {
    expect(frame.sandbox).toBe('allow-scripts allow-same-origin')
    expect(
      ownSite(page.url(), frame.src) && !frame.src.startsWith(new URL(page.url()).origin),
    ).toBe(true)
  }
  await expect(page.locator('iframe[src*="/html2docx."]')).toHaveCount(0)
})

test('html preview cannot run scripts', async ({ page }) => {
  await dropFile(
    page,
    'page.html',
    Buffer.from(
      '<h1>Hi there</h1><script>document.body.dataset.ran = "yes"; parent.document.title = "x"</script>',
    ),
    'text/html',
  )
  await editor(page, 'code')
  const preview = page.frameLocator('.editor-panel:not([hidden]) .code-preview iframe')
  await expect(preview.getByRole('heading', { name: 'Hi there' })).toBeVisible()
  await page.waitForTimeout(300)
  await expect(preview.locator('body')).not.toHaveAttribute('data-ran', 'yes')
  expect(await page.title()).not.toBe('x')
})

test('svg preview is sanitised', async ({ page }) => {
  // .svg opens in the SVG editor by default on beta; Code & Text is chosen here
  await page.evaluate(() => localStorage.setItem('gladoffice.shell.openWith:svg', 'code'))
  await dropFile(
    page,
    'logo.svg',
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="alert(1)"><script>alert(2)</script><rect width="40" height="40" fill="teal"/></svg>',
    ),
    'image/svg+xml',
  )
  const code = await editor(page, 'code')
  const image = code.locator('.code-preview img')
  await expect(image).toBeVisible()
  const source = decodeURIComponent((await image.getAttribute('src'))!)
  expect(source).toContain('<rect')
  expect(source).not.toContain('script')
  expect(source).not.toContain('onload')
})

test('empty files are refused', async ({ page }) => {
  // any other file opens somewhere, as hex at the least (docs/spec/conversions.md)
  await dropFile(page, 'files.bin', Buffer.alloc(0), '')
  await expect(page.getByRole('alert')).toContainText('not a supported file type')
  await expect(page.locator('.editor-panel')).toHaveCount(0)
})

test('an unknown text file opens in Code & Text', async ({ page }) => {
  await dropFile(page, 'settings.conf', Buffer.from('[server]\nport = 8080\n'), '')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('port = 8080')
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText('settings.conf')
})

test('a WebP picture in Markdown exports to Word as a JPEG', async ({ page }) => {
  // docs/spec/architecture.md, Office compatibility on save: pictures
  const webp = 'UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'
  await dropFile(
    page,
    'photo.md',
    Buffer.from(`# Photo\n\n![photo](data:image/webp;base64,${webp})\n`),
    'text/markdown',
  )
  const code = await editor(page, 'code')
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Export as Word…/ }).click()
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()))
  const media = Object.keys(zip.files).filter((path) => /^word\/media\/.+\./.test(path))
  expect(media).toHaveLength(1)
  expect(media[0]).toMatch(/\.jpg$/)
  expect(await zip.file('word/document.xml')!.async('string')).toContain('<w:drawing>')
})

for (const theme of ['light', 'dark'] as const) {
  test(`the Find bar's fields and buttons follow the theme in ${theme}`, async ({ page }) => {
    // docs/spec/editors/code-text.md, Editor: never CodeMirror's stock white fields
    await page.evaluate((t) => localStorage.setItem('gladoffice.ui.theme', t), theme)
    await page.reload()
    await dropFile(page, 'find.txt', Buffer.from('alpha beta\n'), 'text/plain')
    const code = await editor(page, 'code')
    await code.getByRole('button', { name: 'Find', exact: true }).click()
    const panel = code.locator('.cm-search')
    await expect(panel).toBeVisible()
    const looks = await panel.evaluate((root) => {
      const token = (value: string) => {
        const probe = document.createElement('span')
        probe.style.color = value
        root.append(probe)
        const color = getComputedStyle(probe).color
        probe.remove()
        return color
      }
      const field = getComputedStyle(root.querySelector('.cm-textfield')!)
      const button = getComputedStyle(root.querySelector('.cm-button')!)
      return {
        surface: token('var(--surface)'),
        text: token('var(--text)'),
        border: token('var(--border)'),
        field: [field.backgroundColor, field.color, field.borderTopColor],
        button: [
          button.backgroundColor,
          button.color,
          button.borderTopColor,
          button.backgroundImage,
        ],
      }
    })
    expect(looks.field).toEqual([looks.surface, looks.text, looks.border])
    expect(looks.button).toEqual([looks.surface, looks.text, looks.border, 'none'])
  })
}
