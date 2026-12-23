// SPDX-License-Identifier: Apache-2.0
// Library pictures (docs/spec/editors.md, Library pictures): Replace suggests pictures for a
// template's picture, ranked by the template's styles, on the real picture index.
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CanvasElement, ImageElement } from '../../packages/artboard/src/types'
import { gladDocument } from './glad-file'
import { fallbackFileApis, useTemplate } from './helpers'

const TEMPLATE = 'De Hooiberg, A Season Together'

const library: Promise<Record<string, { styles: string[] }>> = readFile(
  join(__dirname, '..', '..', 'packages', 'templates', 'assets', 'library.json'),
  'utf8',
).then((text) => JSON.parse(text).pictures)

async function artboard(page: Page): Promise<FrameLocator> {
  const iframe = page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  // an editor's first open can pass 30 s on a loaded runner (helpers.ts, EDITOR_OPEN_MS)
  const open = { timeout: 120_000 }
  await expect(iframe).toBeVisible(open)
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, open)
  const frame = page.frameLocator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  await expect(frame.locator('.artboard-viewport [data-artboard-page]').first()).toBeVisible()
  return frame
}

let saves = 0
async function saved(page: Page, frame: FrameLocator, testInfo: TestInfo) {
  const next = page.waitForEvent('download')
  await frame.locator('.artboard-root').press('Control+s')
  const download = await next
  const path = testInfo.outputPath(`${++saves}-${download.suggestedFilename()}`)
  await download.saveAs(path)
  return await gladDocument(await readFile(path))
}

/** the document's pictures (role `picture`) by id, in page order (a new document has new ids) */
function images(elements: CanvasElement[], out = new Map<string, ImageElement>()) {
  for (const el of elements) {
    if (el.type === 'image' && el.role === 'picture') out.set(el.id, el)
    if (el.type === 'group') images(el.children, out)
  }
  return out
}

/** the largest picture's id */
const largest = (shown: Map<string, ImageElement>) =>
  [...shown.values()].sort((a, b) => b.width * b.height - a.width * a.height)[0]!.id

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('replace picture suggests pictures for the template', async ({ page }, testInfo) => {
  await page
    .locator('.templates-section')
    .getByRole('link', { name: /^See all / })
    .click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  await gallery.getByPlaceholder('Search by name, tag or style').fill(TEMPLATE)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await useTemplate(gallery.getByTestId('template-card'))
  const frame = await artboard(page)
  const before = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  const garden = largest(before)

  await frame.locator(`.artboard-viewport [data-el-id="${garden}"]`).click()
  await frame.locator('[data-replace-picture]').click()
  const menu = frame.locator('[data-replace-menu]')
  await expect(menu.getByText('Suggested')).toBeVisible()
  await expect(menu.locator('[data-suggested-picture]').first()).toBeVisible({ timeout: 30_000 })
  const offered = await menu
    .locator('[data-suggested-picture]')
    .evaluateAll((buttons) => buttons.map((b) => (b as HTMLElement).dataset.suggestedPicture!))
  expect(offered).toHaveLength(12)
  // none the document already shows
  const shownNames = [...before.values()].map((img) => img.picture)
  expect(offered.some((name) => shownNames.includes(name))).toBe(false)
  // ranked by the template's styles: the first shares one with the template's own picture
  const records = await library
  const own = records[before.get(garden)!.picture!]!.styles
  expect(records[offered[0]!]!.styles.some((style) => own.includes(style))).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('replace-menu.png') })
  const shown = frame.locator(`.artboard-viewport [data-el-id="${garden}"] img`).first()
  const source = () =>
    shown.evaluate((img: HTMLImageElement) => `${img.src.length}:${img.src.slice(-64)}`)
  const was = await source()
  await menu.locator(`[data-suggested-picture="${offered[0]}"]`).click()
  await expect(menu).toHaveCount(0)
  // the menu closes at once; the picture is fetched and copied in after that
  await expect.poll(source).not.toBe(was)
  const after = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  expect(after.get(garden)!.picture).toBe(offered[0])
  // copied into the document, as the template's pictures are
  expect(after.get(garden)!.src).toMatch(/^data:image\//)
  // one undo step brings the picture back
  await frame.locator('.artboard-root').press('Control+z')
  const undone = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  expect(undone.get(garden)!.picture).toBe(before.get(garden)!.picture)
})
