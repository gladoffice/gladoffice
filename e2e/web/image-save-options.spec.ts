// SPDX-License-Identifier: Apache-2.0
// The save options of a Save As in the Image tab (docs/spec/image-editor.md, Full image
// editor → Formats, Save options): a PNG with a palette, an animated GIF's own frame timing,
// lossless WebP and a Deflate TIFF, each read back.
import { writeFile } from 'node:fs/promises'
import { inflateSync } from 'node:zlib'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { gifDelays, timedGif } from '../../packages/image-editor/tests/gif-fixture'
import { editor, fallbackFileApis, fileMenuItem, menuEntries, openFile, pickMenu } from './helpers'
import { browserWritesWebp } from './helpers/webp'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const W = 64
const H = 48
/** the gradient's color at (x, y) */
const rgbAt = (x: number, y: number) => [
  Math.round((x * 255) / (W - 1)),
  Math.round((y * 255) / (H - 1)),
  128,
]

/** an uncompressed 24-bit TGA of a gradient (thousands of colors), top row first */
function gradientTga(): Buffer {
  const header = [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, W, 0, H, 0, 24, 0x20]
  const pixels: number[] = []
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [r, g, b] = rgbAt(x, y)
      pixels.push(b!, g!, r!)
    }
  const footer = [0, 0, 0, 0, 0, 0, 0, 0, ...Buffer.from('TRUEVISION-XFILE.\0', 'latin1')]
  return Buffer.from([...header, ...pixels, ...footer])
}

const delaysOf = (gif: Buffer) => gifDelays(new Uint8Array(gif))

/** Save As `format`; `choose` sets the save options on the card before OK; the file written */
async function saveWith(
  page: Page,
  testInfo: TestInfo,
  filename: string,
  format: string,
  choose: (card: ReturnType<Page['locator']>) => Promise<void>,
) {
  const next = page.waitForEvent('download')
  await fileMenuItem(page, /^Save As…/)
  const chooser = page.locator('#save-format-dialog')
  await pickMenu(chooser, format)
  await chooser.getByRole('button', { name: 'Save', exact: true }).click()
  const root = await editor(page, 'image')
  const card = root.locator('[data-pe-dialog] [data-pe-save-options]')
  await expect(card).toBeVisible()
  await choose(card)
  await expect(card.locator('[data-pe-quality-size]')).toContainText('File size')
  await page.screenshot({
    path: `${process.env.GLADOFFICE_SHOTS ?? testInfo.outputPath('')}/${filename}-card.png`,
  })
  await card.locator('[data-pe-quality-ok]').click()
  const download = await next
  const path = testInfo.outputPath(filename)
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  return { path, bytes: await (await import('node:fs/promises')).readFile(path) }
}

/** the pixels the browser decodes from `bytes`, as RGBA */
async function decodeInPage(page: Page, bytes: Buffer, type: string): Promise<number[]> {
  return page.evaluate(
    async ({ b64, type }) => {
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bin], { type }))
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      return [...ctx.getImageData(0, 0, bitmap.width, bitmap.height).data]
    },
    { b64: bytes.toString('base64'), type },
  )
}

async function openGradient(page: Page, testInfo: TestInfo) {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  const path = testInfo.outputPath('gradient.tga')
  await writeFile(path, gradientTga())
  await openFile(page, path)
  const root = await editor(page, 'image')
  await expect(root.getByText(`${W} × ${H} px`)).toBeVisible()
}

test('Save As PNG with 64 colors writes an indexed PNG', async ({ page }, testInfo) => {
  await openGradient(page, testInfo)
  const saved = await saveWith(page, testInfo, 'gradient.png', 'png', async (card) => {
    // the shared Select: its trigger opens the list, a row picks
    await card.locator('[data-pe-save-colors]').click()
    await card.locator('[role="option"][data-value="64"]').click()
    await card.locator('[data-pe-save-dither]').check()
  })
  // colour type 3 with a PLTE of at most 64 entries
  expect(saved.bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
  expect(saved.bytes[25]).toBe(3)
  const plte = saved.bytes.indexOf('PLTE', 0, 'latin1')
  expect(saved.bytes.readUInt32BE(plte - 4) / 3).toBeLessThanOrEqual(64)
  const idat = saved.bytes.indexOf('IDAT', 0, 'latin1')
  expect(
    inflateSync(saved.bytes.subarray(idat + 4, idat + 4 + saved.bytes.readUInt32BE(idat - 4)))
      .length,
  ).toBe((W + 1) * H)
  // the browser reads it: at most 64 colors, close to the gradient
  const pixels = await decodeInPage(page, saved.bytes, 'image/png')
  const colors = new Set<string>()
  let error = 0
  for (let i = 0; i < W * H; i++) {
    colors.add(pixels.slice(i * 4, i * 4 + 4).join())
    const [r, g] = rgbAt(i % W, Math.floor(i / W))
    error += Math.abs(pixels[i * 4]! - r!) + Math.abs(pixels[i * 4 + 1]! - g!)
  }
  expect(colors.size).toBeLessThanOrEqual(64)
  expect(colors.size).toBeGreaterThan(16)
  expect(error / (W * H)).toBeLessThan(40)
})

test('an animated GIF keeps its frame timing through Save As', async ({ page }, testInfo) => {
  await page.goto('/#/new/image')
  await editor(page, 'image')
  const path = testInfo.outputPath('timed.gif')
  await writeFile(path, timedGif([50, 200, 700]))
  await openFile(page, path)
  const root = await editor(page, 'image')
  // it opens as an animation: a frame strip of three frames (the Frames group is folded in Layers)
  await expect(root.locator('.pe-frame-thumb')).toHaveCount(3)
  const first = await saveWith(page, testInfo, 'timed-copy.gif', 'gif', async (card) => {
    await expect(card.locator('[data-pe-save-original]')).toBeChecked()
    await expect(card.locator('[data-pe-save-delay]')).toBeDisabled()
  })
  expect(delaysOf(first.bytes)).toEqual([50, 200, 700])
  // the copy opens with the same timing and saves it again
  await openFile(page, first.path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('timed-copy.gif')
  await expect((await editor(page, 'image')).locator('.pe-frame-thumb')).toHaveCount(3)
  const again = await saveWith(page, testInfo, 'timed-again.gif', 'gif', async (card) => {
    await expect(card.locator('[data-pe-save-original]')).toBeChecked()
  })
  expect(delaysOf(again.bytes)).toEqual([50, 200, 700])
  // without the original timing every frame takes the delay typed
  const even = await saveWith(page, testInfo, 'timed-even.gif', 'gif', async (card) => {
    await card.locator('[data-pe-save-original]').uncheck()
    await card.locator('[data-pe-save-delay]').fill('250')
  })
  expect(delaysOf(even.bytes)).toEqual([250, 250, 250])
})

test('lossless WebP decodes to the same pixels and a Deflate TIFF opens again', async ({
  page,
}, testInfo) => {
  test.slow()
  await openGradient(page, testInfo)
  if (await browserWritesWebp(page)) {
    const webp = await saveWith(page, testInfo, 'gradient.webp', 'webp', async (card) => {
      await card.locator('[data-pe-save-lossless]').check()
      await expect(card.locator('[data-pe-quality-slider]')).toBeDisabled()
    })
    expect(webp.bytes.subarray(12, 16).toString('latin1')).toBe('VP8L')
    const pixels = await decodeInPage(page, webp.bytes, 'image/webp')
    const expected = Array.from({ length: W * H }, (_, i) => [
      ...rgbAt(i % W, Math.floor(i / W)),
      255,
    ]).flat()
    expect(pixels).toEqual(expected)
  } else {
    // Safari: WebP is not offered at all (image-editor.md, Never a wrong label)
    await fileMenuItem(page, /^Save As…/)
    const chooser = page.locator('#save-format-dialog')
    expect((await menuEntries(chooser)).map((entry) => entry.value)).not.toContain('webp')
    await page.keyboard.press('Escape')
    await expect(chooser).toHaveCount(0)
  }

  const tiff = await saveWith(page, testInfo, 'gradient.tif', 'tiff', async (card) => {
    await card.locator('[data-pe-save-compression]').click()
    await card.locator('[role="option"][data-value="deflate"]').click()
  })
  expect(tiff.bytes.length).toBeLessThan(W * H * 4)
  await openFile(page, tiff.path)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('gradient.tif')
  await expect((await editor(page, 'image')).getByText(`${W} × ${H} px`)).toBeVisible()
})
