// SPDX-License-Identifier: Apache-2.0
// Pictures for a style (docs/spec/editors.md, Pictures for a style): a template created
// with a style from the gallery gets pictures of that style, and Replace offers pictures
// for the document's style, on the real picture index.
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { CanvasElement, ImageElement } from '../../packages/artboard/src/types'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'
import { fallbackFileApis, useTemplate } from './helpers'

const TEMPLATE = 'De Hooiberg, A Season Together'
/** its nine picture slots (a garden scene and eight vegetables) */
const SLOTS = 9
const STYLE = 'woodcut'

const library: Promise<Record<string, { styles: string[] }>> = readFile(
  join(__dirname, '..', '..', 'packages', 'templates', 'assets', 'library.json'),
  'utf8',
).then((text) => JSON.parse(text).pictures)

async function artboard(page: Page): Promise<FrameLocator> {
  const iframe = page.locator('.editor-panel:not([hidden]) iframe[data-editor-kind]')
  await expect(iframe).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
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
  return parseGladOfficeFile(await readFile(path, 'utf8'))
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

test('a template created with a style gets pictures of that style', async ({ page }, testInfo) => {
  await page
    .getByRole('button', { name: /^See all / })
    .first()
    .click()
  const gallery = page.locator('#template-gallery')
  await expect(gallery.getByTestId('template-card').first()).toBeVisible({ timeout: 30_000 })
  // the style bar: woodcut
  await gallery.locator('[data-style-choice]').click()
  const picker = gallery.locator('[data-style-picker]')
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill(STYLE)
  await picker.locator(`[data-style-card="${STYLE}"]`).getByRole('button').first().click()
  await expect(picker).toHaveCount(0)
  await gallery.getByPlaceholder('Search by name, tag or style').fill(TEMPLATE)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  // the card is drawn in the style, its pictures filled
  await expect(gallery.locator('[data-style-preview="ready"]').first()).toBeVisible({
    timeout: 30_000,
  })
  await page.screenshot({ path: testInfo.outputPath('gallery-card.png') })
  await useTemplate(gallery.getByTestId('template-card'))
  const frame = await artboard(page)
  await expect(frame.locator('.artboard-viewport img').first()).toBeVisible()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: testInfo.outputPath('created.png') })

  const doc = await saved(page, frame, testInfo)
  expect(doc.style?.id).toBe(STYLE)
  const records = await library
  const shown = images(doc.pages[0]!.elements)
  const names = [...shown.values()].map((img) => img.picture)
  // every slot has a library picture, none twice, none the template's own
  expect(names).toHaveLength(SLOTS)
  expect(names.every(Boolean)).toBe(true)
  expect(new Set(names).size).toBe(SLOTS)
  expect(names.some((name) => name!.startsWith('tl015-'))).toBe(false)
  // ranked for the style: the style's own pictures first (it has hundreds)
  for (const name of names) expect(records[name!]!.styles).toContain(STYLE)
  // the pictures are in the document itself
  const garden = shown.get(largest(shown))!
  expect(garden.src).toMatch(/^data:image\//)
  expect(garden.naturalAspect).toBeGreaterThan(0)
})

test('replace picture offers pictures for the document style', async ({ page }, testInfo) => {
  await page
    .getByRole('button', { name: /^See all / })
    .first()
    .click()
  const gallery = page.locator('#template-gallery')
  await gallery.locator('[data-style-choice]').click()
  const picker = gallery.locator('[data-style-picker]')
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill(STYLE)
  await picker.locator(`[data-style-card="${STYLE}"]`).getByRole('button').first().click()
  await gallery.getByPlaceholder('Search by name, tag or style').fill(TEMPLATE)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await useTemplate(gallery.getByTestId('template-card'))
  const frame = await artboard(page)
  const before = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  const garden = largest(before)

  await frame.locator(`.artboard-viewport [data-el-id="${garden}"]`).click()
  await frame.locator('[data-replace-picture]').click()
  const menu = frame.locator('[data-replace-menu]')
  await expect(menu.locator('[data-style-picture]').first()).toBeVisible({ timeout: 30_000 })
  const offered = await menu
    .locator('[data-style-picture]')
    .evaluateAll((buttons) => buttons.map((b) => (b as HTMLElement).dataset.stylePicture!))
  expect(offered).toHaveLength(12)
  // none the document already shows
  const shownNames = [...before.values()].map((img) => img.picture)
  expect(offered.some((name) => shownNames.includes(name))).toBe(false)
  const records = await library
  expect(records[offered[0]!]!.styles).toContain(STYLE)
  await page.screenshot({ path: testInfo.outputPath('replace-menu.png') })
  await menu.locator(`[data-style-picture="${offered[0]}"]`).click()
  await expect(menu).toHaveCount(0)
  const after = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  expect(after.get(garden)!.picture).toBe(offered[0])
  // copied into the document, as the template's pictures are
  expect(after.get(garden)!.src).toMatch(/^data:image\//)
  // one undo step brings the picture back
  await frame.locator('.artboard-root').press('Control+z')
  const undone = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  expect(undone.get(garden)!.picture).toBe(before.get(garden)!.picture)
})

test('changing the style swaps template pictures, keeps an uploaded one, and one undo restores them', async ({
  page,
}, testInfo) => {
  // the template as designed
  await page
    .getByRole('button', { name: /^See all / })
    .first()
    .click()
  const gallery = page.locator('#template-gallery')
  await gallery.getByPlaceholder('Search by name, tag or style').fill(TEMPLATE)
  await expect(gallery.getByTestId('template-card')).toHaveCount(1, { timeout: 60_000 })
  await useTemplate(gallery.getByTestId('template-card'))
  const frame = await artboard(page)
  const designed = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  expect([...designed.values()].every((img) => img.picture?.startsWith('tl015-'))).toBe(true)

  // the user's own picture in the smallest slot
  const own = [...designed.values()].sort((a, b) => a.width * a.height - b.width * b.height)[0]!
  await frame.locator(`.artboard-viewport [data-el-id="${own.id}"]`).click()
  await frame
    .locator('input[type="file"][accept="image/*"]')
    .first()
    .setInputFiles(
      join(
        __dirname,
        '..',
        '..',
        'packages',
        'templates',
        'src',
        'fixtures',
        'library',
        'quiet.png',
      ),
    )
  await expect
    .poll(
      async () =>
        images((await saved(page, frame, testInfo)).pages[0]!.elements).get(own.id)!.picture,
    )
    .toBeUndefined()
  const uploaded = images((await saved(page, frame, testInfo)).pages[0]!.elements)

  // Style panel › Choose a style › woodcut
  const panel = frame.locator('[data-style-panel]')
  await expect(async () => {
    if (!(await panel.isVisible()))
      await frame.getByRole('button', { name: 'Style', exact: true }).first().click()
    await expect(panel).toBeVisible({ timeout: 2000 })
  }).toPass()
  await expect(panel.locator('[data-style-pictures-toggle]')).toBeChecked()
  await panel.getByRole('button', { name: 'Choose a style' }).click()
  const picker = frame.locator('[data-style-picker]')
  await picker.getByRole('searchbox', { name: 'Search styles' }).fill(STYLE)
  await picker.locator(`[data-style-card="${STYLE}"]`).getByRole('button').first().click()
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', STYLE, {
    timeout: 30_000,
  })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: testInfo.outputPath('restyled.png') })
  const styled = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  const records = await library
  for (const [id, img] of styled) {
    if (id === own.id) {
      // the upload stays as it was
      expect(img.src).toBe(uploaded.get(id)!.src)
      expect(img.picture).toBeUndefined()
      continue
    }
    expect(img.picture).not.toBe(designed.get(id)!.picture)
    expect(img.pictureOrigin).toBe(designed.get(id)!.picture)
    expect(records[img.picture!]!.styles).toContain(STYLE)
    expect(img.src).toMatch(/^data:image\//)
  }

  // one undo: the style and every picture as before
  await frame.locator('.artboard-root').press('Control+z')
  await expect(panel.locator('[data-current-style]')).toHaveAttribute('data-current-style', '')
  const undone = images((await saved(page, frame, testInfo)).pages[0]!.elements)
  for (const [id, img] of undone) expect(img.src).toBe(uploaded.get(id)!.src)
})
