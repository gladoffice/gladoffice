// SPDX-License-Identifier: Apache-2.0
// Design (the artboard editor): templates on Home open as designs, a blank
// design starts from Home, and both save as .glad files.
import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import {
  createDocument,
  createImage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import {
  allowClipboard,
  closeActive,
  dropFile,
  editor,
  fallbackFileApis,
  feature3d,
  featureSvg,
  featureVideo,
  keepColorScheme,
  openEditorTemplateLibrary,
  openFile,
  endShowFromPresenter,
  openPresenterView,
  repoRoot,
  saveDownload,
  useTemplate,
  homeCardName,
} from './helpers'
import { carryPictures } from './helpers/clipboard'
import { independentlyReadPdfText } from './pdf-helpers'
import { configureProvider } from './agent-helpers'
import { listHomeCards } from '../../apps/web/src/home-layout'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'

const designReady = (page: Page) => editor(page, 'design')

async function saveDesign(page: Page, testInfo: import('@playwright/test').TestInfo) {
  const next = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  expect(download.suggestedFilename()).toMatch(/\.glad$/)
  return gladDocument(await readFile(path))
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a template opens as a design and saves as .glad', async ({ page }, testInfo) => {
  const strip = page.locator('.templates-section')
  await expect(strip).toBeVisible()
  await useTemplate(strip.getByTestId('template-card').first())
  const frame = await designReady(page)
  await expect(page.locator('.tab.design[aria-selected="true"]')).toHaveCount(1)
  await frame.locator('body').click({ position: { x: 5, y: 5 } })
  const saved = await saveDesign(page, testInfo)
  expect(saved.pages?.length).toBeGreaterThan(0)
})

test('a blank design starts from Home', async ({ page }, testInfo) => {
  await page.locator('.create-card.design').click()
  await designReady(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(/design/i)
  const saved = await saveDesign(page, testInfo)
  expect(saved.pages?.length).toBe(1)
})

test('a new deck saves as Untitled presentation.glad', async ({ page }, testInfo) => {
  await page.locator('.create-card.slides').click()
  await editor(page, 'slides')
  const saved = await saveDownload(page, testInfo, 'deck.glad')
  expect(saved.download.suggestedFilename()).toBe('Untitled presentation.glad')
})

test('a .glad file reopens in the editor its kind names', async ({ page }, testInfo) => {
  test.slow()
  for (const [button, kind, name] of [
    ['New Slides', 'slides', 'Talk.glad'],
    ['New Design', 'design', 'Poster.glad'],
  ] as const) {
    await page.getByRole('link', { name: homeCardName(button) }).click()
    await editor(page, kind)
    const saved = await saveDownload(page, testInfo, name)
    expect(saved.download.suggestedFilename()).toMatch(/\.glad$/)
    const doc = await gladDocument(saved.bytes)
    expect(doc.kind === 'deck').toBe(kind === 'slides')
    await closeActive(page)
    await openFile(page, saved.path)
    await editor(page, kind)
    await expect(page.locator(`.tab.${kind}[aria-selected="true"]`)).toHaveCount(1)
    await closeActive(page)
  }
})

test('fonts load only from our origin', async ({ page }) => {
  // the template, picture and font sites are ours too (docs/spec/architecture.md,
  // Templates, Pictures site and Fonts site)
  const templateSite = process.env.GLADOFFICE_TEST_TEMPLATES_URL
  // one or more picture sites, comma-separated (docs/testing/e2e.md, picture-site mode)
  const pictureSites = process.env.GLADOFFICE_TEST_IMAGES_URL?.split(',').filter(Boolean) ?? []
  const fontSite = process.env.GLADOFFICE_TEST_FONTS_URL
  const foreign: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (templateSite && url.startsWith(templateSite) && request.resourceType() !== 'font') return
    if (pictureSites.some((site) => url.startsWith(site)) && request.resourceType() !== 'font')
      return
    if (fontSite && url.startsWith(fontSite)) return
    if (!url.startsWith(new URL(page.url()).origin) && /^https?:/.test(url)) foreign.push(url)
  })
  // WebKit's first Home load can hold its main thread for tens of seconds on a busy machine
  await useTemplate(page.locator('.templates-section').getByTestId('template-card').first(), {
    timeout: 60_000,
  })
  await designReady(page)
  await page.waitForTimeout(1500)
  expect(foreign).toEqual([])
})

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' })
  test.beforeEach(({ page, colorScheme }) => keepColorScheme(page, colorScheme))

  test('the design editor follows the dark theme', async ({ page }) => {
    await page.locator('.create-card.design').click()
    const frame = await designReady(page)
    await expect(frame.locator('.gladoffice-artboard[data-theme="dark"]').first()).toBeAttached()
  })
})

test('a new document keeps the shell name until it is saved', async ({ page }) => {
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(
    'Untitled document',
  )
})

test('resized copies open as new unsaved designs', async ({ page }, testInfo) => {
  test.slow()
  await page.locator('.create-card.design').click()
  const frame = await designReady(page)
  await frame.getByRole('button', { name: 'Resize', exact: true }).click()
  await frame.getByRole('button', { name: 'Create resized copies' }).click()
  // the new design is A4 portrait, so the 16:9 size lists turned, as 1080 × 1920
  await frame.locator('[data-preset="presentation-16-9"]').click()
  await frame.getByRole('button', { name: /Create copies \(1\)/ }).click()
  await expect(page.locator('.tab.design')).toHaveCount(2)
  const copy = page.locator('.tab.design[aria-selected="true"]')
  await expect(copy).toHaveClass(/is-dirty/)
  const copyFrame = await designReady(page)
  await copyFrame.locator('body').click({ position: { x: 5, y: 5 } })
  const saved = await saveDesign(page, testInfo)
  expect(saved.pages?.length).toBe(1)
  expect((saved as { width?: number; height?: number }).height).toBe(1920)
})

test('Home shows templates in one even row, and category chips open the gallery there', async ({
  page,
}) => {
  const strip = page.locator('.templates-section')
  const row = strip.locator('[data-strip-row]')
  await expect(row.getByTestId('template-card').first()).toBeVisible()
  const heights = await row
    .locator('[data-card-frame]')
    .evaluateAll((frames) =>
      frames.map((frame) => Math.round(frame.getBoundingClientRect().height)),
    )
  expect(heights.length).toBeGreaterThan(6)
  expect(new Set(heights).size).toBe(1)
  // More templates are a scroll away, not a page away.
  const [scroll, client] = await row.evaluate((el) => [el.scrollWidth, el.clientWidth])
  expect(scroll).toBeGreaterThan(client)
  await strip.getByRole('link', { name: 'Resume', exact: true }).click()
  const gallery = page.getByRole('dialog', { name: 'Template library' })
  await expect(gallery).toBeVisible()
  await expect(gallery.getByRole('link', { name: 'Resume', exact: true }).first()).toHaveAttribute(
    'aria-current',
    'page',
  )
})

test('a design exports as PNG and JPG at its size, and copies as an image', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  // Linux WebKit's clipboard cannot be read back
  const readClipboard = browserName !== 'webkit'
  if (readClipboard) {
    await allowClipboard(context)
    await carryPictures(page)
    await page.goto('/')
  }
  await page.locator('.create-card.design').click()
  const frame = await designReady(page)
  const exportAs = async (format: 'PNG' | 'JPG') => {
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    const dialog = frame.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle(`Export as ${format}`).click()
    await dialog.getByRole('button', { name: '1x', exact: true }).click()
    const next = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    const download = await next
    const path = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(path)
    await expect(dialog).toBeHidden()
    return readFile(path)
  }
  const png = await exportAs('PNG')
  expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
  // IHDR width and height of a new (A4 portrait) design at 1×
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([794, 1123])
  const jpg = await exportAs('JPG')
  expect([...jpg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])

  if (!readClipboard) return
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  await frame.getByRole('button', { name: 'Copy this page as an image' }).click()
  await expect(frame.getByText('Copied — paste it anywhere')).toBeVisible()
  const types = await frame
    .locator('body')
    .evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => [...item.types]))
  expect(types).toContain('image/png')
})

/** Opens a design whose text uses these families (docs/spec/fonts.md, Exports). */
async function fontDesign(page: Page, texts: [string, string][]) {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.elements = texts.map(([fontFamily, text], i) =>
    createText({ text, fontFamily, fontSize: 64, x: 80, y: 120 + i * 200, width: 900 }),
  )
  await dropFile(page, 'Fonts.glad', gladBytes(doc), GLAD_MIME)
  const frame = await designReady(page)
  await expect(frame.getByText(texts[0]![1]).first()).toBeVisible()
  return frame
}

test('a short Chinese title downloads only its static CJK slices', async ({ page }, testInfo) => {
  const faces = JSON.parse(
    await readFile(resolve(repoRoot, 'packages/fonts/hosted/mashanzheng/faces.json'), 'utf8'),
  ) as { faces: { file: string }[] }
  const hashes = new Set(faces.faces.map((face) => face.file.slice(0, 16)))
  const downloaded = new Map<string, number>()
  page.on('response', (response) => {
    const hash = /\/([a-f0-9]{16})(?:-[^/]+)?\.woff2$/.exec(new URL(response.url()).pathname)?.[1]
    if (hash && hashes.has(hash))
      downloaded.set(response.url(), Number(response.headers()['content-length']))
  })
  const title = '春日山水'
  const frame = await fontDesign(page, [['Ma Shan Zheng', title]])
  const text = frame.locator('[data-el-type="text"]').filter({ hasText: title }).last()
  await expect
    .poll(() =>
      text.evaluate(async () => {
        await document.fonts.ready
        return [...document.fonts].filter(
          (f) => f.family.replace(/["']/g, '') === 'Ma Shan Zheng' && f.status === 'loaded',
        ).length
      }),
    )
    .toBeGreaterThan(1)
  expect(downloaded.size).toBeGreaterThan(1)
  expect(downloaded.size).toBeLessThan(10)
  const bytes = [...downloaded.values()].reduce((sum, size) => sum + size, 0)
  expect(bytes).toBeGreaterThan(0)
  expect(bytes).toBeLessThan(300_000)
  console.log('Ma Shan Zheng first use', JSON.stringify({ title, files: downloaded.size, bytes }))
  const pdf = await exportDesign(page, frame, 'PDF', testInfo)
  expect((await independentlyReadPdfText(pdf)).replace(/\s/g, '')).toContain(title)
})

async function exportDesign(
  page: Page,
  frame: Awaited<ReturnType<typeof designReady>>,
  format: 'PDF' | 'HTML' | 'SVG' | 'JPG',
  testInfo: import('@playwright/test').TestInfo,
  asksForFonts = false,
) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${format}`).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  if (asksForFonts)
    await page
      .getByRole('dialog')
      .filter({ hasText: 'aren’t available here and will be replaced' })
      .getByRole('button', { name: 'Export', exact: true })
      .click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  await expect(dialog).toBeHidden()
  return new Uint8Array(await readFile(path))
}

// PNG and PDF draw the page through the same picture (export/rasterize.ts)
test('a JPG export keeps the soft edges of a shape', async ({ page }, testInfo) => {
  const doc = createDocument({ width: 400, height: 300 })
  doc.pages[0]!.elements = [
    createShape({ x: 100, y: 50, width: 200, height: 200, fill: '#1d4ed8', softEdge: 40 }),
  ]
  await dropFile(page, 'Soft.glad', gladBytes(doc), GLAD_MIME)
  const frame = await designReady(page)
  const jpg = await exportDesign(page, frame, 'JPG', testInfo)
  // the red of the middle, and just inside the left and the top edge
  const reds = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const context = new OffscreenCanvas(400, 300).getContext('2d')!
    context.drawImage(bitmap, 0, 0, 400, 300)
    return [
      [200, 150],
      [103, 150],
      [200, 53],
    ].map(([x, y]) => context.getImageData(x!, y!, 1, 1).data[0]!)
  }, Buffer.from(jpg).toString('base64'))
  expect(reds[0]).toBeLessThan(45)
  expect(reds[1]).toBeGreaterThan(200)
  expect(reds[2]).toBeGreaterThan(200)
})

test("a JPG export shows the page's own background colour", async ({ page }, testInfo) => {
  const doc = createDocument({ width: 400, height: 300 })
  // document content: the same colour in both themes
  doc.pages[0]!.background = '#1d4ed8'
  await dropFile(page, 'Blue.glad', gladBytes(doc), GLAD_MIME)
  const frame = await designReady(page)
  const jpg = await exportDesign(page, frame, 'JPG', testInfo)
  expect([...jpg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  // decoded by the browser: the centre pixel is the page's blue, not white
  const pixel = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const x = Math.floor(bitmap.width / 2)
    const y = Math.floor(bitmap.height / 2)
    return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]
  }, Buffer.from(jpg).toString('base64'))
  const [r, g, b] = [0x1d, 0x4e, 0xd8]
  for (const [got, want] of pixel.map((v, i) => [v, [r, g, b][i]!]))
    expect(Math.abs(got! - want)).toBeLessThan(12)
})

test('a PDF export writes GladOffice-font text as real text in that font', async ({
  page,
}, testInfo) => {
  const frame = await fontDesign(page, [['Lora', 'Quarterly results']])
  const bytes = await exportDesign(page, frame, 'PDF', testInfo)
  // read before the PDF, as the notice closes by itself
  await expect(frame.getByText('Exported', { exact: true })).toBeVisible()
  expect(await independentlyReadPdfText(bytes)).toContain('Quarterly results')
  const pdf = await PDFDocument.load(bytes)
  const fonts = pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) =>
      object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')
        ? [String(object.get(PDFName.of('BaseFont')))]
        : [],
    )
  expect(fonts.join(' ')).toMatch(/Lora/)
})

test("an export without a font's bytes names the font in its notice", async ({
  page,
}, testInfo) => {
  // a family no machine has: no bytes to embed, no permission prompt
  const frame = await fontDesign(page, [
    ['GladOffice Missing Sans', 'Made elsewhere'],
    ['Lora', 'Quarterly results'],
  ])
  // asked once for each file and set of fonts: not again before the HTML
  await exportDesign(page, frame, 'PDF', testInfo, true)
  await expect(
    frame.getByText(
      'Exported. Text in GladOffice Missing Sans is part of the page image, not selectable text',
    ),
  ).toBeVisible()
  await exportDesign(page, frame, 'HTML', testInfo)
  await expect(
    frame.getByText(
      'Exported. Not embedded, so other devices may show another font: GladOffice Missing Sans',
    ),
  ).toBeVisible()
})

test('mixed Chinese and Arabic or Thai text draws in the fallback fonts', async ({
  page,
}, testInfo) => {
  // docs/spec/fonts.md, Script fallback: Noto Sans SC has no Arabic or Thai letters
  const frame = await fontDesign(page, [
    ['Noto Sans SC', '多哈滨海路١٤号'],
    ['Noto Sans SC', '请给我一份米饭 ขอข้าวหนึ่งจาน'],
  ])
  const editorFrame = (await (await page
    .locator('iframe[data-editor-kind="design"]')
    .last()
    .elementHandle())!.contentFrame())!
  await expect
    .poll(
      () =>
        editorFrame.evaluate(() =>
          [...document.fonts]
            .filter((f) => f.status === 'loaded')
            .map((f) => f.family.replace(/^["']|["']$/g, '')),
        ),
      { timeout: 30_000 },
    )
    .toEqual(expect.arrayContaining(['Noto Sans Arabic', 'Noto Sans Thai']))
  await page
    .locator('iframe[data-editor-kind="design"]')
    .last()
    .screenshot({ path: testInfo.outputPath('mixed-scripts.png') })
  // the PDF embeds the fallbacks for the characters they draw
  const bytes = await exportDesign(page, frame, 'PDF', testInfo)
  const pdf = await PDFDocument.load(bytes)
  const fonts = pdf.context
    .enumerateIndirectObjects()
    .flatMap(([, object]) =>
      object instanceof PDFDict && object.get(PDFName.of('Type')) === PDFName.of('Font')
        ? [String(object.get(PDFName.of('BaseFont')))]
        : [],
    )
    .join(' ')
  expect(fonts).toMatch(/NotoSansArabic/)
  expect(fonts).toMatch(/NotoSansThai/)
  expect(await independentlyReadPdfText(bytes)).toContain('请给我一份米饭')
})

test('home lists the categories in order', async ({ page }) => {
  // docs/spec/shell.md, Home, Create: Video, SVG and 3D only with their switches on
  const titles: Record<string, string> = {
    docs: 'Document',
    sheets: 'Spreadsheet',
    slides: 'Presentation',
    design: 'Design',
    web: 'Website & App',
    movie: 'Video',
    pdf: 'PDF',
    image: 'Image',
    svg: 'SVG Vector',
    code: 'Code & Text',
    music: 'Music & Scores',
    audio: 'Audio',
    scene3d: '3D',
    viewers: 'Other viewers/editors',
    convert: 'Batch convert',
  }
  // the spec's order (owner, 2026-11-14: Image and SVG before Code & Text)
  const switches: Record<string, boolean> = {
    movie: featureVideo,
    svg: featureSvg,
    scene3d: feature3d,
  }
  const cards = Object.keys(titles).filter((id) => switches[id] ?? true)
  expect(listHomeCards(feature3d, featureSvg, featureVideo)).toEqual(cards)
  await expect(page.locator('.create-card .card-title')).toHaveText(cards.map((id) => titles[id]))
})

test('the Design template library offers designs by category and size', async ({ page }) => {
  await page.locator('.create-card.design').click()
  const frame = await designReady(page)
  // a new design opens with no side panel; the rail's Templates opens the library over it
  await expect(frame.locator('[data-side-panel]')).toHaveCount(0)
  const library = await openEditorTemplateLibrary(frame)
  // the size starts at the design's own shape
  await expect(library.locator('[data-filter-button="size"]')).toContainText('This size')
  const categories = library.locator('[data-gallery-frame] aside nav .category-name')
  await expect(categories.first()).toHaveText('All')
  await expect.poll(() => categories.count()).toBeGreaterThan(2)
  const names = await categories.allTextContents()
  // presentations, websites and app screens belong to their own editors
  expect(names.filter((name) => /^(Presentation|Website|Mobile App)$/.test(name))).toEqual([])
  // the video categories belong to Video alone (docs/spec/video.md, 1)
  expect(names.filter((name) => /^(Landscape Video|Mobile Video|Story)$/.test(name))).toEqual([])
  await frame.locator('[data-command="library.Close"]').click()
  await expect(library).toBeHidden()
})

test('the Website & App template library switches between websites and app screens', async ({
  page,
}) => {
  await page.locator('.create-card.web').click()
  const frame = await designReady(page)
  await expect(frame.locator('[data-side-panel]')).toHaveCount(0)
  const library = await openEditorTemplateLibrary(frame)
  const nav = library.locator('[data-gallery-frame] aside nav')
  const categories = nav.locator('.category-name')
  await expect(categories.first()).toHaveText('All')
  // websites and app screens only, on the open document's kind
  await expect
    .poll(async () => (await categories.allTextContents()).sort())
    .toEqual(['All', 'Mobile App', 'Website'])
  const websites = nav.locator('.category-link').filter({ hasText: /^Website/ })
  const apps = nav.locator('.category-link').filter({ hasText: /^Mobile App/ })
  await expect(websites).toHaveAttribute('aria-current', 'page')
  await apps.click()
  await expect(apps).toHaveAttribute('aria-current', 'page')
  await expect(websites).not.toHaveAttribute('aria-current', 'page')
  // the first card is an app screen
  await expect(library.getByTestId('template-card').first()).toHaveAttribute(
    'title',
    / — Mobile App$/,
  )
})

test('web design exports a zip with index.html and assets', async ({ page }, testInfo) => {
  await page.locator('.create-card.web').click()
  const frame = await designReady(page)
  await expect(frame.getByText('1440 × 1024 px')).toBeVisible()
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText('Untitled website')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  await dialog.getByRole('button', { name: 'Website folder (.zip)' }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.zip$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const { unzipSync } = await import('fflate')
  const names = Object.keys(unzipSync(new Uint8Array(await readFile(path))))
  expect(names).toContain('index.html')
})

test.describe('the mocked provider', () => {
  // the service worker would fetch the provider itself, out of page.route's sight (WebKit)
  test.use({ serviceWorkers: 'block' })
  test('semantic export opens the generated code in Code & Text (mocked provider)', async ({
    page,
  }) => {
    const requests: string[] = []
    await page.route('https://api.anthropic.com/v1/messages', async (route) => {
      const cors = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'POST',
      }
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: cors })
      requests.push(route.request().postData() ?? '')
      await route.fulfill({
        status: 200,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify({
          content: [
            {
              type: 'text',
              text: '```html\n<!doctype html><html><body><main><h1>Generated page</h1></main></body></html>\n```',
            },
          ],
          stop_reason: 'end_turn',
        }),
      })
    })
    // No AI control shows until a provider is configured.
    await page.locator('.create-card.web').click()
    let frame = await designReady(page)
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    await frame.getByRole('dialog', { name: 'Export' }).getByTitle('Export as HTML').click()
    await expect(frame.getByRole('button', { name: 'Generate semantic code' })).toBeHidden()
    await page.keyboard.press('Escape')

    await configureProvider(page)

    frame = await designReady(page)
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    await frame.getByRole('dialog', { name: 'Export' }).getByTitle('Export as HTML').click()
    await frame.getByRole('button', { name: 'Generate semantic code' }).click()
    const code = page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="code"]')
    await expect(code.locator('.cm-content')).toContainText('Generated page', { timeout: 120_000 })
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('.html')
    // the request carried the design's description and a render of its first page
    expect(requests).toHaveLength(1)
    expect(requests[0]).toContain('semantic')
    expect(requests[0]).toContain('image/png')
  })
})

test("the status bar's page button hides and shows the slide rail", async ({ page }) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Presentation', exact: true })
    .click()
  await useTemplate(
    page.getByRole('dialog', { name: 'Template library' }).getByTestId('template-card').first(),
  )
  const frame = await designReady(page)
  const rail = frame.locator('[data-slide-rail]')
  await expect(rail).toBeVisible()
  const toggle = frame.getByRole('button', { name: /^Page \d+ \/ \d+$/ }).last()
  await toggle.click()
  await expect(rail).toHaveCount(0)
  await toggle.click()
  await expect(rail).toBeVisible()
})

test('a deck shows a slide rail and speaker notes, and notes survive save', async ({
  page,
  context,
}, testInfo) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Presentation', exact: true })
    .click()
  await useTemplate(
    page.getByRole('dialog', { name: 'Template library' }).getByTestId('template-card').first(),
  )
  const frame = await designReady(page)
  const rail = frame.locator('[data-slide-rail]')
  await expect(rail).toBeVisible()
  await expect(frame.locator('[data-page-strip]')).toHaveCount(0)
  const slides = await rail.locator('[data-page-thumb]').count()
  expect(slides).toBeGreaterThan(1)
  await frame.locator('textarea[data-speaker-notes]').fill('Thank the volunteers')
  const saved = await saveDesign(page, testInfo)
  expect((saved.pages as { notes?: string }[])[0]?.notes).toBe('Thank the volunteers')

  // presenter view: the slides on this page, the notes in a new window that drives them
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const audience = frame.locator('[data-audience-slide]')
  await expect(audience).toHaveAttribute('data-index', '0')
  const presenter = popup.locator('[data-presenter]')
  await expect(presenter).toContainText('Thank the volunteers')
  await presenter.press('ArrowRight')
  await expect(audience).toHaveAttribute('data-index', '1')
  // the filmstrip jumps; the timer pauses; B blanks the audience's screen too
  await presenter.locator('[data-filmstrip] button').first().click()
  await expect(audience).toHaveAttribute('data-index', '0')
  await presenter.locator('[data-timer-pause]').click()
  await expect(presenter.locator('[data-timer-pause]')).toHaveAttribute('aria-pressed', 'true')
  await presenter.press('b')
  await expect(frame.locator('[data-show-screen="black"]')).toBeVisible()
  await presenter.press('b')
  await expect(frame.locator('[data-show-screen]')).toHaveCount(0)
  await endShowFromPresenter(popup)
  await expect(audience).toHaveCount(0)
  await expect.poll(() => popup.isClosed()).toBe(true)
})

// a template never names the document (shell.md, Names never come from a template)
test('a design made from a template is named Untitled in its kind', async ({ page }) => {
  await useTemplate(page.locator('.templates-section').getByTestId('template-card').first())
  await designReady(page)
  await expect(page.locator('.tab[aria-selected="true"] .tab-title')).toHaveText(/^Untitled /)
})

test('a deck exports as PowerPoint', async ({ page }, testInfo) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: 'Presentation', exact: true })
    .click()
  await useTemplate(
    page.getByRole('dialog', { name: 'Template library' }).getByTestId('template-card').first(),
  )
  const frame = await designReady(page)
  const slides = await frame.locator('[data-slide-rail] [data-page-thumb]').count()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  const next = page.waitForEvent('download')
  // a deck starts on PowerPoint
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.pptx$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const { unzipSync } = await import('fflate')
  const names = Object.keys(unzipSync(new Uint8Array(await readFile(path))))
  expect(names).toContain('ppt/presentation.xml')
  expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(slides)
  // shapes, lines and pictures (SVG rasterised) all made it into the file
  await expect(frame.getByText(/could not be exported to PowerPoint/)).toHaveCount(0)
})

test('an empty picture frame exports to PowerPoint as a marked frame', async ({
  page,
}, testInfo) => {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages[0]!.elements.push(
    createImage({ role: 'picture', radius: 'circle', x: 200, y: 100, width: 400, height: 400 }),
  )
  await dropFile(page, 'Frames.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle('Export as PowerPoint', { exact: true }).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  await expect(frame.getByText(/could not be exported to PowerPoint/)).toHaveCount(0)
  const { strFromU8, unzipSync } = await import('fflate')
  const slide = strFromU8(unzipSync(new Uint8Array(await readFile(path)))['ppt/slides/slide1.xml']!)
  // the frame keeps its place: a grey ellipse that opens as the frame again
  expect(slide).toMatch(/<p:cNvPr id="\d+" name="Picture Frame \d+" descr="gladoffice:frame /)
  expect(slide).toContain('<a:prstGeom prst="ellipse">')
  expect(slide).toContain(`<a:off x="${200 * 6350}" y="${100 * 6350}"/>`)
})

test('a design in Recent files shows a thumbnail of its first page', async ({ page }) => {
  const doc = createDocument({ width: 1080, height: 1080 })
  doc.pages[0]!.background = '#d33922'
  await dropFile(page, 'Thumbnail.glad', gladBytes(doc), GLAD_MIME)
  await designReady(page)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const row = page.locator('.recent-files li', { hasText: 'Thumbnail.glad' })
  const thumbnail = row.locator('img.recent-thumbnail')
  await expect(thumbnail).toHaveAttribute('src', /^data:image\/jpeg/, { timeout: 30_000 })
  // drawn from the page: its middle is the page's red
  const pixel = await thumbnail.evaluate(async (img: HTMLImageElement) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const context = canvas.getContext('2d')!
    context.drawImage(img, 0, 0)
    return [...context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data]
  })
  expect(pixel[0]).toBeGreaterThan(180)
  expect(pixel[1]).toBeLessThan(110)
  // a reload shows the stored picture
  await page.reload()
  await expect(
    page.locator('.recent-files li', { hasText: 'Thumbnail.glad' }).locator('img'),
  ).toHaveAttribute('src', /^data:image\/jpeg/)
})
