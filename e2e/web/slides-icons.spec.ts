// SPDX-License-Identifier: Apache-2.0
// Library icons (docs/spec/editors.md, Icons): a Phosphor icon in a chosen weight is
// inserted from Elements › Icons, recoloured and saved as PowerPoint, where it is a
// picture drawn as the editor draws it.
import { expect, test, type FrameLocator } from '@playwright/test'
import { resolve } from 'node:path'
import { editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const svgOf = (src: string) => decodeURIComponent(src.slice(src.indexOf(',') + 1))

/** Elements › Icons: the Phosphor set in its duotone weight (two shared Selects) */
async function phosphorDuotone(frame: FrameLocator) {
  await frame.getByRole('combobox', { name: 'Icon set', exact: true }).click()
  await frame.locator('[role="option"][data-value="phosphor"]').click()
  await frame.getByRole('combobox', { name: 'Icon weight', exact: true }).click()
  await frame.locator('[role="option"][data-value="duotone"]').click()
}

test('the icon picker inserts a phosphor icon in the chosen weight', async ({ page }) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await phosphorDuotone(frame)
  await expect(frame.locator('[data-icon-set="phosphor"]')).toBeVisible()
  await frame.getByPlaceholder('Search 1,500+ icons (English)').fill('acorn')
  await frame.locator('[data-icon-set="phosphor"] button[aria-label="acorn"]').click()

  const icon = frame.locator('[data-el-type="image"]:not([data-page-thumb] *) img').first()
  await expect(icon).toBeVisible()
  const svg = svgOf((await icon.getAttribute('src'))!)
  expect(svg).toContain('viewBox="0 0 256 256"')
  // the duotone layer at 0.2 of the icon's colour, the rest filled in it
  expect(svg).toContain('opacity="0.2"')
  expect(svg).toContain('<g fill="#1f232d" stroke="none">')
  expect(svg).not.toContain('currentColor')

  // the toolbar: another weight regenerates the icon
  await frame.locator('[data-icon-weight]').click()
  await frame.locator('[role="option"][data-value="bold"]').click()
  await expect
    .poll(async () => svgOf((await icon.getAttribute('src'))!).includes('opacity="0.2"'))
    .toBe(false)
})

test('a phosphor duotone icon exports to PowerPoint as a picture', async ({ page }, testInfo) => {
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await phosphorDuotone(frame)
  await frame.getByPlaceholder('Search 1,500+ icons (English)').fill('acorn')
  await frame.locator('[data-icon-set="phosphor"] button[aria-label="acorn"]').click()
  await expect(
    frame.locator('[data-el-type="image"]:not([data-page-thumb] *) img').first(),
  ).toBeVisible()

  const saved = await saveDownload(page, testInfo, 'icon.pptx')
  const { unzipSync } = await import('fflate')
  const zip = unzipSync(new Uint8Array(saved.bytes))
  const media = Object.keys(zip).filter((n) => /^ppt\/media\/.+\.png$/.test(n))
  expect(media).toHaveLength(1)
  // a 2× PNG of the 160 px icon, not empty: its pixels carry the two tones
  const png = zip[media[0]!]!
  expect(png.length).toBeGreaterThan(1000)
  const tones = await page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
    const alphas = new Set<number>()
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) alphas.add(Math.round(data[i]! / 32))
    return [...alphas]
  }, Array.from(png))
  // opaque outline pixels and the translucent (0.2) layer
  expect(tones).toContain(8)
  expect(tones.some((a) => a >= 1 && a <= 2)).toBe(true)
})
