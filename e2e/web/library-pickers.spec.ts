// SPDX-License-Identifier: Apache-2.0
// The image library and the SVG assets in the template gallery's frame
// (docs/spec/gallery-frame.md): a gallery-size dialog with the category rail, search and
// filters along the top and the card grid; a category narrows the grid, and a click places
// or opens the choice as before.
import { expect, test, type Locator } from '@playwright/test'
import {
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  sparseBuild,
  sparseNoPictures,
} from './helpers'

test.setTimeout(180_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 1440, height: 900 })
})

/** the dialog is the template gallery's size: min(1600px, 100vw - 32px) by min(1000px, 100vh - 48px) */
async function expectGallerySize(dialog: Locator) {
  const box = (await dialog.boundingBox())!
  expect(Math.round(box.width)).toBe(1440 - 32)
  expect(Math.round(box.height)).toBe(900 - 48)
}

/** a rail entry's count, as the frame shows it after the name */
async function railCount(entry: Locator): Promise<number> {
  return Number((await entry.locator('.category-count').textContent())!.replace(/\D/g, ''))
}

test('the image library opens in a gallery-size dialog and inserts a picture', async ({ page }) => {
  test.skip(sparseBuild, sparseNoPictures)
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await root.locator('[data-pe-image-menu]').click()
  await root.locator('[data-pe-command-libraryInsert]').click()
  // the shell's image library, to insert into this tab (libraries.md, 3)
  const browser = page.locator('#library-dialog')
  await expect(browser).toBeVisible()
  await expect(page).toHaveURL(/#\/image-lib\?insert=/)
  await expect(browser.locator('[data-library-mode] [role="combobox"]')).not.toHaveAttribute(
    'value',
    '',
  )
  await expectGallerySize(browser)
  const rail = browser.locator('[data-gallery-frame] aside nav')
  await expect(rail).toBeVisible()
  // a group narrows the grid to its count
  const group = rail.locator('.category-link').nth(1)
  const count = await railCount(group)
  expect(count).toBeGreaterThan(0)
  await group.click()
  await expect(group).toHaveAttribute('aria-current', 'page')
  await expect(browser.getByTestId('pe-library-status')).toContainText(count.toLocaleString('en'))
  const first = browser.locator('[data-pe-library-item]').first()
  const title = (await first.getAttribute('aria-label'))!
  await first.click()
  await expect(browser).toHaveCount(0)
  await expect(root.locator('[data-pe-layer].pe-active')).toContainText(title)
})

test.describe('the SVG assets in the gallery frame', () => {
  test.skip(!featureSvg, featureSvgOff)

  test('the SVG assets dialog has the gallery frame and opens an asset', async ({ page }) => {
    await page.goto('/#/svg-lib')
    const dialog = page.getByRole('dialog', { name: 'SVG asset library' })
    await expect(dialog).toBeVisible()
    await expectGallerySize(dialog)
    const rail = dialog.locator('[data-gallery-frame] aside nav')
    // the rail's entries are links to the library's address on each category (libraries.md, 1)
    const animals = rail.getByRole('link', { name: /^Animals\b/ })
    const count = await railCount(animals)
    expect(count).toBeGreaterThan(0)
    await animals.click()
    await expect(animals).toHaveAttribute('aria-current', 'page')
    await expect(page).toHaveURL(/#\/svg-lib\?category=animals$/)
    const tiles = dialog.locator('[data-svg-asset]')
    await expect(tiles).toHaveCount(Math.min(count, 60))
    const tile = tiles.first()
    await tile.focus()
    await page.keyboard.press('Enter')
    await editor(page, 'svg')
    await expect(dialog).toHaveCount(0)
  })

  test('the SVG assets panel in Design inserts an asset from a category', async ({ page }) => {
    await page.goto('/')
    await page.locator('.create-card.design').click()
    const frame = await editor(page, 'design')
    // the Elements panel's Libraries open the shell's SVG vector asset library to insert
    // (libraries.md, 5; the Uploads panel no longer holds the assets)
    await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
    await frame.locator('[data-command="panel.elements.SVG vector asset library"]').click()
    const picker = page.locator('#library-dialog')
    await expect(picker).toHaveAttribute('data-library', 'svg-assets')
    await picker
      .locator('aside nav')
      .getByRole('link', { name: /^Vehicles\b/ })
      .click()
    // the cargo bike is a sample: it goes in as an SVG picture (library assets go in as
    // native elements, svg-asset-library.md 13)
    await picker.locator('[data-svg-assets-search]').fill('cargo')
    const tile = picker.locator('[data-svg-asset="svg-cargo-bike"]')
    await expect(tile).toBeVisible()
    await tile.click()
    await expect(
      frame.locator('.artboard-viewport [data-el-type="image"]:not([data-page-thumb] *)'),
    ).toHaveCount(1)
  })
})
