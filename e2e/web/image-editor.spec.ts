// SPDX-License-Identifier: Apache-2.0
// The Image editor kind (docs/spec/image-editor.md): a new picture from Home, a picture
// file opening in it, drawing, undo, Save As writing a PNG, and the formats loaded on use.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { platformShortcuts } from '@gladoffice/i18n'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import {
  chooseImageTool,
  dropFile,
  editor,
  fallbackFileApis,
  nextFrame,
  openFile,
  repoRoot,
  saveDownload,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'
import { expectWellColor } from './color-field'

test.slow()

const PICTURE = resolve(repoRoot, 'packages/templates/assets/img/g31243-jar.webp')
const FIXTURES = resolve(repoRoot, 'packages/image-editor/tests/fixtures')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Home opens a new Image tab and an image file opens in it', async ({ page }) => {
  await page.goto('/')
  await page.locator('.create-card.image').click()
  const pictureTab = await editor(page, 'image')
  await expect(pictureTab.locator('[data-pe-canvas]')).toBeVisible()
  await openFile(page, PICTURE)
  const opened = await editor(page, 'image')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('g31243-jar')
  await expect(opened.locator('[data-pe-layer]')).toHaveCount(1)
})

test('the image editor draws, undoes and saves a PNG', async ({ page }, testInfo) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  const box = (await canvas.boundingBox())!
  const undo = root.getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeDisabled()
  await page.mouse.move(box.x + box.width / 2 - 100, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(undo).toBeEnabled()
  await undo.click()
  await expect(root.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled()
  await root.getByRole('button', { name: 'Redo', exact: true }).click()
  const { bytes } = await saveDownload(page, testInfo, 'drawing.png', 'png')
  expect([...bytes.subarray(1, 4)].map((b) => String.fromCharCode(b)).join('')).toBe('PNG')
})

/** the colour of the editor's canvas at a point of it (fractions of its size) */
async function pixel(canvas: Locator, fx = 0.5, fy = 0.5): Promise<number[]> {
  return canvas.evaluate(
    (node, [fx, fy]) => {
      const c = node as HTMLCanvasElement
      const d = c
        .getContext('2d')!
        .getImageData(Math.floor(c.width * fx!), Math.floor(c.height * fy!), 1, 1).data
      return [d[0]!, d[1]!, d[2]!]
    },
    [fx, fy],
  )
}

/**
 * a brush stroke across the middle of the canvas, after the brush size was changed (the
 * slider keeps the focus); Control+Z takes it away, Control+Y puts it back
 */
async function undoRedoKeys(page: Page, root: Locator) {
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await expect.poll(() => pixel(canvas)).not.toEqual([0, 0, 0])
  const before = await pixel(canvas)
  await root.locator('[data-pe-size]').fill('30')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => pixel(canvas)).not.toEqual(before)
  await nextFrame(canvas)
  const drawn = await pixel(canvas)
  await page.keyboard.press('Control+z')
  await expect.poll(() => pixel(canvas)).toEqual(before)
  await page.keyboard.press('Control+y')
  await expect.poll(() => pixel(canvas)).toEqual(drawn)
  await page.keyboard.press('Control+z')
  await expect.poll(() => pixel(canvas)).toEqual(before)
  await page.keyboard.press('Control+Shift+z')
  await expect.poll(() => pixel(canvas)).toEqual(drawn)
}

test('Ctrl+Z undoes and Ctrl+Y redoes in the Image tab, with another picture open', async ({
  page,
}) => {
  // the first tab's editor stays mounted, hidden: the keys belong to the one in view
  await page.goto('/')
  await page.locator('.create-card.image').click()
  await editor(page, 'image')
  await openFile(page, PICTURE)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('g31243-jar')
  await undoRedoKeys(page, await editor(page, 'image'))
})

test('Ctrl+Z undoes and Ctrl+Y redoes in Edit picture from a design', async ({ page }) => {
  await page.goto('/')
  // a white picture, 400 × 300: above 256 × 256 px, so it opens without Pixel art mode and
  // the Brush (with its size field) stays the Brush group's tool (Pixel art › Turned on by itself)
  const src = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 400
    c.height = 300
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 400, 300)
    return c.toDataURL('image/png')
  })
  const doc = createDocument({ width: 800, height: 600 })
  const picture = createImage({ src, x: 100, y: 100, width: 400, height: 300 })
  doc.pages[0]!.elements.push(picture)
  await dropFile(page, 'Picture.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  const element = frame.locator(`.artboard-page-shell [data-el-id="${picture.id}"]`)
  await element.click()
  await element.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit image', exact: true }).click()
  const modal = frame.locator('[data-image-editor-modal]')
  await undoRedoKeys(page, modal)
})

test('a rectangle selection is filled by Content-aware fill and moved in by Patch', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  // the options row changes height with the tool, so points are kept from the canvas's top left
  const first = (await canvas.boundingBox())!
  const [ox, oy] = [first.width / 2, first.height / 2]
  const at = async (dx = 0, dy = 0) => {
    const box = (await canvas.boundingBox())!
    return [box.x + ox + dx, box.y + oy + dy] as const
  }
  const centre = () =>
    canvas.evaluate(
      (node, [x, y]) => {
        const c = node as HTMLCanvasElement
        const k = c.width / c.getBoundingClientRect().width
        const d = c
          .getContext('2d')!
          .getImageData(Math.floor(x! * k), Math.floor(y! * k), 1, 1).data
        return [d[0]!, d[1]!, d[2]!]
      },
      [ox, oy],
    )
  await expect.poll(centre).toEqual([255, 255, 255])
  // a dot in the foreground colour in the middle of the white picture
  await page.mouse.click(...(await at()))
  await expect.poll(centre).not.toEqual([255, 255, 255])
  // the Content-aware fill tool's Fill selection needs a selection
  await chooseImageTool(root, 'healing', 'contentAwareFill')
  const fill = root.locator('[data-pe-fill]')
  await expect(fill).toBeDisabled()
  await root.locator('[data-pe-group="marquee"]').click()
  await page.mouse.move(...(await at(-30, -30)))
  await page.mouse.down()
  await page.mouse.move(...(await at(30, 30)), { steps: 5 })
  await page.mouse.up()
  // the Healing group shows the tool used last
  await root.locator('[data-pe-group="healing"]').click()
  await expect(fill).toBeEnabled()
  await fill.click()
  await expect.poll(centre).toEqual([255, 255, 255])
  // one undo step brings the dot back; Patch then takes the white from the right instead
  await root.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect.poll(centre).not.toEqual([255, 255, 255])
  await chooseImageTool(root, 'healing', 'patch')
  await page.mouse.move(...(await at()))
  await page.mouse.down()
  await page.mouse.move(...(await at(120, 0)), { steps: 5 })
  await page.mouse.up()
  await expect.poll(centre).toEqual([255, 255, 255])
})

test("the tool rail's flyout chooses the ellipse and keys switch tools, colours and zoom", async ({
  page,
}) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  // the device's own scale (Desktop Safari's is 2); a page zoom would change it
  const dpr = await page.evaluate(() => window.devicePixelRatio)
  const active = root.locator('[data-pe-group][aria-pressed="true"]')
  const bar = root.locator('[data-pe-options]')
  const height = (await bar.boundingBox())!.height
  // the flyout from a right-click on the group's button
  await root.locator('[data-pe-group="marquee"]').click({ button: 'right' })
  await root.locator('[data-pe-flyout-tool="selectEllipse"]').click()
  await expect(active).toHaveAttribute('data-pe-tool', 'selectEllipse')
  expect((await bar.boundingBox())!.height).toBe(height)
  // a letter chooses its group's tool, Shift+letter the group's next one
  await page.keyboard.press('e')
  await expect(active).toHaveAttribute('data-pe-tool', 'eraser')
  await page.keyboard.press('Shift+J')
  await expect(active).toHaveAttribute('data-pe-tool', 'heal')
  expect((await bar.boundingBox())!.height).toBe(height)
  await page.keyboard.press('b')
  await expect(active).toHaveAttribute('data-pe-tool', 'brush')
  // [ makes the brush smaller
  await expect(root.locator('[data-pe-size]')).toHaveValue('16')
  await page.keyboard.press('[')
  await expect(root.locator('[data-pe-size]')).toHaveValue('11')
  // X swaps the colours, D resets them to black on white
  const foreground = root.locator('[data-pe-foreground]')
  await page.keyboard.press('x')
  await expectWellColor(foreground, '#ffffff')
  await page.keyboard.press('d')
  await expectWellColor(foreground, '#000000')
  // Alt+Backspace fills the picture (there is no selection) with the foreground
  await expect.poll(() => pixel(canvas)).toEqual([255, 255, 255])
  await page.keyboard.press('Alt+Backspace')
  await expect.poll(() => pixel(canvas)).toEqual([0, 0, 0])
  // Ctrl+Alt+1 shows the picture at 100 % (Ctrl+Alt+0 is Fit width, as in the design editor)
  const percent = root.locator('.pe-status [data-zoom-percent]')
  await expect(percent).not.toHaveText('100%')
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(percent).toHaveText('100%')
  // by key code: the Minus key zooms out on any layout; the page itself never zooms
  await page.keyboard.press('Control+Minus')
  await expect(percent).not.toHaveText('100%')
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(dpr)
  // the status bar: Keyboard shortcuts, the view tools (Hand, Zoom), the zoom group and the two fits
  const status = root.locator('.pe-status')
  const names = await status
    .locator('button, [role="slider"]')
    .evaluateAll((all) =>
      all.filter((c) => (c as HTMLElement).offsetParent).map((c) => c.getAttribute('aria-label')),
    )
  expect(names).toEqual([
    'Keyboard shortcuts',
    'Hand',
    'Zoom tool',
    'Zoom out',
    'Zoom',
    'Zoom in',
    expect.stringMatching(/^Zoom level \d+%$/),
    'Fit width',
    'Fit width & height',
  ])
  await status.getByRole('button', { name: 'Fit width & height' }).click()
  const fitted = await percent.textContent()
  await page.keyboard.press('Control+Alt+Digit1')
  await expect(percent).toHaveText('100%')
  await page.keyboard.press('Control+Digit0')
  await expect(percent).toHaveText(fitted!)
  // ? opens the shortcuts list, Escape closes it
  await page.keyboard.press('?')
  await expect(root.locator('[data-shortcuts-dialog]')).toBeVisible()
  await expect(root.locator('[data-shortcuts-dialog]')).toContainText(platformShortcuts('⌥⌘0'))
  await expect(root.locator('[data-shortcuts-dialog]')).toContainText(platformShortcuts('⌥⌘1'))
  await page.keyboard.press('Escape')
  await expect(root.locator('[data-shortcuts-dialog]')).toHaveCount(0)
})

test('a PSD opens with its layers and saves as TIFF', async ({ page }, testInfo) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  await openFile(page, resolve(FIXTURES, 'layers.psd'))
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('layers.psd')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-layer]')).toHaveCount(2)
  const { bytes } = await saveDownload(page, testInfo, 'layers.tif', 'tiff')
  // a TIFF header, either byte order (UTIF.js writes big-endian)
  expect(String.fromCharCode(...bytes.subarray(0, 4))).toMatch(/^(?:II\*\0|MM\0\*)$/)
  // the other formats loaded on use write their own headers (AVIF's encoder is WebAssembly)
  const avif = await saveDownload(page, testInfo, 'layers.avif', 'avif')
  expect(String.fromCharCode(...avif.bytes.subarray(4, 12))).toBe('ftypavif')
  const gif = await saveDownload(page, testInfo, 'layers.gif', 'gif')
  expect(String.fromCharCode(...gif.bytes.subarray(0, 6))).toBe('GIF89a')
  const psd = await saveDownload(page, testInfo, 'layers.psd', 'psd')
  expect(String.fromCharCode(...psd.bytes.subarray(0, 4))).toBe('8BPS')
})

test('the Pixel art mode notice closes on a phone in Arabic', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.goto('/')
  const picture = await readFile(resolve(repoRoot, 'e2e/fixtures/conversion-matrix/pic.png'))
  await dropFile(page, 'pic.png', picture, 'image/png')
  const close = page.locator('[data-pe-notice-close]')
  await expect(close).toBeVisible({ timeout: 60_000 })
  for (const part of [page.locator('.pe-notice'), close]) {
    const box = (await part.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  }
  await close.click()
  await expect(close).toHaveCount(0)
})

test('a HEIC opens where the browser decodes HEVC, and says why where it does not', async ({
  page,
}) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  const hevc = await page.evaluate(async () =>
    typeof VideoDecoder === 'undefined'
      ? false
      : Boolean((await VideoDecoder.isConfigSupported({ codec: 'hvc1.3.E.L30' })).supported),
  )
  await openFile(page, resolve(FIXTURES, 'tiny.heic'))
  if (hevc) {
    const root = await editor(page, 'image')
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('tiny.png')
    await expect(root.getByText('64 × 48 px')).toBeVisible()
  } else
    await expect(
      page.getByText('This browser cannot open HEIC images.', { exact: false }),
    ).toBeVisible()
})
