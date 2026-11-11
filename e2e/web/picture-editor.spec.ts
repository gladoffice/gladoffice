// SPDX-License-Identifier: Apache-2.0
// The Picture editor kind (docs/spec/picture-editor.md): a new picture from Home, a picture
// file opening in it, drawing, undo, Save As writing a PNG, and the formats loaded on use.
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

test.setTimeout(120_000)
const PICTURE = resolve(repoRoot, 'packages/templates/assets/img/g31243-jar.webp')
const FIXTURES = resolve(repoRoot, 'packages/picture-editor/tests/fixtures')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test('Home opens a new Picture tab and a picture file opens in it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'New Picture', exact: true }).click()
  const pictureTab = await editor(page, 'picture')
  await expect(pictureTab.locator('[data-pe-canvas]')).toBeVisible()
  await openFile(page, PICTURE)
  const opened = await editor(page, 'picture')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('g31243-jar')
  await expect(opened.locator('[data-pe-layer]')).toHaveCount(1)
})

test('the picture editor draws, undoes and saves a PNG', async ({ page }, testInfo) => {
  await page.goto('/#/new/picture')
  const root = await editor(page, 'picture')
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

test('a PSD opens with its layers and saves as TIFF', async ({ page }, testInfo) => {
  await page.goto('/#/new/picture')
  await editor(page, 'picture')
  await openFile(page, resolve(FIXTURES, 'layers.psd'))
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('layers.psd')
  const root = await editor(page, 'picture')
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

test('a HEIC opens where the browser decodes HEVC, and says why where it does not', async ({
  page,
}) => {
  await page.goto('/#/new/picture')
  await editor(page, 'picture')
  const hevc = await page.evaluate(async () =>
    typeof VideoDecoder === 'undefined'
      ? false
      : Boolean((await VideoDecoder.isConfigSupported({ codec: 'hvc1.3.E.L30' })).supported),
  )
  await openFile(page, resolve(FIXTURES, 'tiny.heic'))
  if (hevc) {
    const root = await editor(page, 'picture')
    await expect(page.locator('.tab[aria-selected="true"]')).toContainText('tiny.png')
    await expect(root.getByText('64 × 48 px')).toBeVisible()
  } else await expect(page.getByText('This browser cannot open HEIC pictures.', { exact: false })).toBeVisible()
})
