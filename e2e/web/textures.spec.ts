// SPDX-License-Identifier: Apache-2.0
// Shades and procedural textures (docs/spec/editors.md, Shades and procedural textures):
// a texture on a slide's background and on a shape, shades on shapes, and the PNG,
// PowerPoint and HTML exports. With GLADOFFICE_SHOTS=<dir> the run keeps its screenshots
// and exports there.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { editor, fallbackFileApis, insertSlideShape } from './helpers'

const SHOTS = process.env.GLADOFFICE_SHOTS

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'New Slides', exact: true }).click()
})

async function exportAs(page: Page, frame: ReturnType<Page['frameLocator']>, format: string) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${format}`).click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(await download.failure()).toBeNull()
  return download
}

test('a texture on the background and shades on shapes reach PNG, PowerPoint and HTML', async ({
  page,
  context,
}, testInfo) => {
  const out = SHOTS ?? testInfo.outputPath('shots')
  mkdirSync(out, { recursive: true })
  const frame = await editor(page, 'slides')

  // the slide's background: linen, tinted over the page colour
  await frame.getByRole('button', { name: 'Page background color', exact: true }).click()
  await frame.locator('[data-fill-tab="texture"]').click()
  await expect(frame.locator('[data-textures] [data-texture] img')).toHaveCount(10)
  await frame.locator('[data-texture="linen"]').click()
  await expect(frame.locator('[data-texture="linen"]')).toHaveAttribute('aria-pressed', 'true')
  const slide = frame.locator('[data-artboard-page]:not([data-page-thumb] *)').first()
  await expect(slide.locator('[data-bg-image="tile"]')).toHaveCount(1)
  if (SHOTS) await page.screenshot({ path: join(out, '1-background-texture-picker.png') })
  await page.keyboard.press('Escape')

  // shades: made from the first shape's colour, then three shapes take three steps
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  const spots = [0.2, 0.45, 0.7]
  for (const [i, x] of spots.entries()) {
    await insertSlideShape(frame, 'rect', { x, y: 0.35 })
    await frame.getByRole('button', { name: 'Fill color', exact: true }).click()
    if (i === 0) {
      await frame.locator('[data-make-shades]').first().click()
      await expect(frame.locator('[data-ramps] [data-ramp] button')).toHaveCount(7)
      if (SHOTS) await page.screenshot({ path: join(out, '2-shades-in-colour-picker.png') })
    }
    await frame
      .locator('[data-ramps] [data-ramp] button')
      .nth(1 + i * 2)
      .click()
    await page.keyboard.press('Escape')
  }
  // a fourth shape gets a terrazzo texture over its own colour
  await insertSlideShape(frame, 'circle', { x: 0.45, y: 0.75 })
  await frame.getByRole('button', { name: 'Fill color', exact: true }).click()
  await frame.locator('[data-fill-tab="texture"]').click()
  await frame.locator('[data-texture="terrazzo"]').click()
  if (SHOTS) await page.screenshot({ path: join(out, '3-shape-texture-picker.png') })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const fills = await slide
    .locator('[data-el-id] svg > path[data-shape-d]')
    .evaluateAll((paths) => paths.map((p) => p.getAttribute('fill')))
  expect(new Set(fills.filter((f) => f?.startsWith('#'))).size).toBe(3)
  expect(fills.some((f) => f?.endsWith('-picture)'))).toBe(true)
  if (SHOTS) await slide.screenshot({ path: join(out, '4-editor-slide.png') })

  // PNG
  const png = await exportAs(page, frame, 'PNG')
  await png.saveAs(join(out, 'export.png'))

  // PowerPoint: tiled picture fills
  const pptx = await exportAs(page, frame, 'PowerPoint')
  const pptxPath = join(out, 'export.pptx')
  await pptx.saveAs(pptxPath)
  const { unzipSync } = await import('fflate')
  const parts = unzipSync(new Uint8Array(readFileSync(pptxPath)))
  const slideXml = new TextDecoder().decode(parts['ppt/slides/slide1.xml'])
  expect(slideXml.match(/<a:tile /g)?.length).toBe(2)

  // HTML: the page's texture is a CSS background, and the textures add no script
  const html = await exportAs(page, frame, 'HTML')
  const zipPath = join(out, 'export-html.zip')
  await html.saveAs(zipPath)
  const files = unzipSync(new Uint8Array(readFileSync(zipPath)))
  const dir = join(out, 'html')
  for (const [name, bytes] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), bytes)
  }
  const exported = await context.newPage()
  await exported.goto(pathToFileURL(join(dir, 'index.html')).href)
  const ground = exported.locator('.artboard-slide [data-bg-image="tile"]').first()
  await expect(ground).toHaveCSS('background-repeat', 'repeat')
  await expect(ground).toHaveCSS('background-image', /data:image\/png/)
  await exported.screenshot({ path: join(out, '5-html-export.png') })
})
