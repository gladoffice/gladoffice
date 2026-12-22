// SPDX-License-Identifier: Apache-2.0
// Design exports read back (docs/spec/editors.md, Design, Exports; docs/spec/design-docx-export.md):
// a PNG and a copied image without their background, an SVG written through the Export
// dialog, and the Word file a design becomes.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import { NEUTRAL_FILTERS, type ImageElement } from '../../packages/artboard/src/types'
import { dropFile, fallbackFileApis } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

async function designReady(page: Page) {
  await expect(page.locator('iframe[data-editor-kind="design"]').last()).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  return page.frameLocator('iframe[data-editor-kind="design"]').last()
}

/** a two-page 400 × 400 design: page 1 red with a blue square and text, page 2 green */
async function openDesign(page: Page) {
  const doc = createDocument({ width: 400, height: 400 })
  doc.name = 'Readback'
  doc.pages[0]!.background = '#ff0000'
  doc.pages[0]!.elements = [
    createShape({ x: 150, y: 150, width: 100, height: 100, fill: '#0000ff' }),
    createText({ text: 'Hello export', x: 20, y: 20, width: 360, fontSize: 32, color: '#111111' }),
  ]
  const second = createPage('#00ff00')
  second.elements = [createText({ text: 'Second page', x: 20, y: 20, width: 360, fontSize: 32 })]
  doc.pages.push(second)
  await dropFile(page, 'Readback.glad', gladBytes(doc), GLAD_MIME)
  const frame = await designReady(page)
  await expect(frame.getByText('Hello export').first()).toBeVisible()
  return frame
}

async function exportDialog(frame: FrameLocator) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await expect(dialog).toBeVisible()
  return dialog
}

async function download(
  page: Page,
  dialog: ReturnType<FrameLocator['getByRole']>,
  testInfo: import('@playwright/test').TestInfo,
) {
  const next = page.waitForEvent('download')
  await control(dialog, 'dialog.export.Export').click()
  const file = await next
  const path = testInfo.outputPath(file.suggestedFilename())
  await file.saveAs(path)
  return { name: file.suggestedFilename(), bytes: await readFile(path) }
}

/** a control by its coverage id (docs/testing/coverage.md) */
const control = (scope: FrameLocator | Locator, id: string) =>
  scope.locator(`[data-command="${id}"]`)

/**
 * turns on a switch whose checkbox is visually hidden: a click on its label, as a user
 * does, unless it is on already (the dialog keeps its choices while the editor is open)
 */
async function turnOn(scope: Locator, id: string) {
  if (!(await control(scope, id).isChecked()))
    await scope.locator(`label:has(> [data-command="${id}"])`).click()
  await expect(control(scope, id)).toBeChecked()
}

/** RGBA at (x, y) of a PNG, as fractions of its size, decoded by the browser */
const pixels = (page: Page, png: Buffer, points: [number, number][]) =>
  page.evaluate(
    async ({ bytes, points }) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
      )
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      return points.map(([x, y]) => [
        ...ctx.getImageData(Math.floor(x * bitmap.width), Math.floor(y * bitmap.height), 1, 1).data,
      ])
    },
    { bytes: [...png], points },
  )

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Transparent background exports a PNG without the page colour, and copies it without', async ({
  page,
  context,
  browserName,
}, testInfo) => {
  const frame = await openDesign(page)
  // with its background: the corner is the page's red
  let dialog = await exportDialog(frame)
  await control(dialog, 'export.png').click()
  const opaque = await download(page, dialog, testInfo)
  expect(await pixels(page, opaque.bytes, [[0.01, 0.99]])).toEqual([[255, 0, 0, 255]])

  dialog = await exportDialog(frame)
  await control(dialog, 'export.png').click()
  await turnOn(dialog, 'dialog.export.transparent')
  const clear = await download(page, dialog, testInfo)
  expect(clear.name).toBe('Readback.png')
  const [corner, middle] = await pixels(page, clear.bytes, [
    [0.01, 0.99],
    [0.5, 0.5],
  ])
  // no background: the corner is see-through, the square still opaque blue
  expect(corner![3]).toBe(0)
  expect(middle).toEqual([0, 0, 255, 255])

  // Copy this page as an image takes the same switch (Chromium alone reads the clipboard)
  if (browserName !== 'chromium') return
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  dialog = await exportDialog(frame)
  await control(dialog, 'export.png').click()
  await turnOn(dialog, 'dialog.export.transparent')
  await control(dialog, 'dialog.export-footer.Copy this page as an image').click()
  await expect(frame.getByText('Copied — paste it anywhere')).toBeVisible()
  const copied = await frame.locator('body').evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const bitmap = await createImageBitmap(await item!.getType('image/png'))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data]
    return { corner: at(2, bitmap.height - 2), middle: at(bitmap.width / 2, bitmap.height / 2) }
  })
  expect(copied.corner[3]).toBe(0)
  expect(copied.middle).toEqual([0, 0, 255, 255])
})

test('SVG from the Export dialog reads back: the current page alone, or every page in a ZIP', async ({
  page,
}, testInfo) => {
  const frame = await openDesign(page)
  let dialog = await exportDialog(frame)
  await control(dialog, 'export.svg').click()
  await expect(control(dialog, 'dialog.export.Current page')).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const one = await download(page, dialog, testInfo)
  expect(one.name).toBe('Readback.svg')
  const read = await page.evaluate((text) => {
    const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement
    const fills = [...svg.querySelectorAll('[fill]')].map((n) =>
      n.getAttribute('fill')!.toLowerCase(),
    )
    return {
      root: svg.localName,
      size: [svg.getAttribute('width'), svg.getAttribute('height')],
      text: svg.textContent ?? '',
      fills,
      error: !!svg.querySelector('parsererror'),
    }
  }, one.bytes.toString('utf8'))
  expect(read.error).toBe(false)
  expect(read.root).toBe('svg')
  expect(read.size.map((v) => parseFloat(v!))).toEqual([400, 400])
  expect(read.text.replace(/\s+/g, ' ')).toContain('Hello export')
  expect(read.text).not.toContain('Second page')
  expect(read.fills).toEqual(expect.arrayContaining(['#ff0000', '#0000ff']))

  dialog = await exportDialog(frame)
  await control(dialog, 'export.svg').click()
  await control(dialog, 'dialog.export.pages-all').click()
  const all = await download(page, dialog, testInfo)
  expect(all.name).toBe('Readback-svg.zip')
  const files = unzipSync(new Uint8Array(all.bytes))
  const svgs = Object.keys(files)
    .filter((f) => f.endsWith('.svg'))
    .sort()
  expect(svgs).toHaveLength(2)
  const texts = svgs.map((f) => strFromU8(files[f]!))
  expect(texts.join('\n')).toContain('Second page')
  expect(texts.join('\n')).toMatch(/#00ff00/i)
})

/** a solid red PNG drawn by the browser, as a data URL */
const redPicture = (page: Page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(40, 40)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(0, 0, 40, 40)
    const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
    return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`
  })

/** a 400 × 400 white design with one red picture in its middle, filtered or recoloured */
async function openPicture(page: Page, look: Partial<ImageElement>) {
  const doc = createDocument({ width: 400, height: 400 })
  doc.name = 'Picture'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = [
    createImage({
      src: await redPicture(page),
      x: 100,
      y: 100,
      width: 200,
      height: 200,
      naturalAspect: 1,
      ...look,
    }),
  ]
  await dropFile(page, 'Picture.glad', gladBytes(doc), GLAD_MIME)
  return designReady(page)
}

const gray = ([r, g, b]: number[]) => Math.max(r!, g!, b!) - Math.min(r!, g!, b!) <= 6

test('PowerPoint receives PNG pictures with their filters drawn into the pixels', async ({
  page,
}, testInfo) => {
  const frame = await openPicture(page, {
    filters: { ...NEUTRAL_FILTERS, grayscale: 100 },
  })
  const dialog = await exportDialog(frame)
  await control(dialog, 'export.pptx').click()
  const out = await download(page, dialog, testInfo)
  const files = unzipSync(new Uint8Array(out.bytes))
  const media = Object.keys(files).filter((n) => /^ppt\/media\/[^/]+\.png$/.test(n))
  expect(media).toHaveLength(1)
  const [middle] = await pixels(page, Buffer.from(files[media[0]!]!), [[0.5, 0.5]])
  // a browser without canvas filters (WebKit 26: Safari, Playwright's WebKit) keeps the picture
  // as it is (docs/spec/pptx-mapping.md, Export)
  if (!(await page.evaluate(() => 'filter' in CanvasRenderingContext2D.prototype)))
    expect(middle!.slice(0, 3)).toEqual([255, 0, 0])
  else {
    // red through grayscale(100%): one grey, no longer red, and no filter left to apply
    expect(gray(middle!)).toBe(true)
    expect(middle![0]).toBeLessThan(200)
  }
  const slide = strFromU8(files['ppt/slides/slide1.xml']!)
  expect(slide).not.toMatch(/<a:grayscl\b/)
})

test('The PDF and image exports retain the picture’s recolour effect', async ({
  page,
}, testInfo) => {
  const frame = await openPicture(page, { recolor: { kind: 'grayscale' } })
  for (const format of ['export.png', 'export.jpeg'] as const) {
    const dialog = await exportDialog(frame)
    await control(dialog, format).click()
    const out = await download(page, dialog, testInfo)
    const [middle, corner] = await pixels(page, out.bytes, [
      [0.5, 0.5],
      [0.05, 0.05],
    ])
    expect(gray(middle!), format).toBe(true)
    expect(middle![0], format).toBeLessThan(200)
    // the white page around it, within JPEG's error
    expect(Math.min(...corner!.slice(0, 3)), format).toBeGreaterThan(245)
  }
  // the PDF's page is one picture of the same capture: its JPEG, decoded by the browser
  const dialog = await exportDialog(frame)
  await control(dialog, 'export.pdf').click()
  const pdf = await download(page, dialog, testInfo)
  const jpeg = /\/Filter\s*\/DCTDecode[\s\S]*?stream\r?\n/.exec(pdf.bytes.toString('latin1'))
  expect(jpeg).not.toBeNull()
  const start = jpeg!.index + jpeg![0].length
  const end = pdf.bytes.indexOf('endstream', start)
  const [inPdf] = await pixels(page, pdf.bytes.subarray(start, end), [[0.5, 0.5]])
  expect(gray(inPdf!)).toBe(true)
  expect(inPdf![0]).toBeLessThan(200)
})

test('a design exported to Word holds its text, the current page alone or every page', async ({
  page,
}, testInfo) => {
  const frame = await openDesign(page)
  const word = async (range: 'dialog.export.Current page' | 'dialog.export.pages-all') => {
    const dialog = await exportDialog(frame)
    await control(dialog, 'dialog.export.docx').click()
    await control(dialog, range).click()
    const out = await download(page, dialog, testInfo)
    expect(out.name).toBe('Readback.docx')
    const files = unzipSync(new Uint8Array(out.bytes))
    // every run's text, joined
    const xml = strFromU8(files['word/document.xml']!)
    return [...xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')
  }
  const current = await word('dialog.export.Current page')
  expect(current).toContain('Hello export')
  expect(current).not.toContain('Second page')
  const all = await word('dialog.export.pages-all')
  expect(all).toContain('Hello export')
  expect(all).toContain('Second page')
})
