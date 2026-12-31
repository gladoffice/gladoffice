// SPDX-License-Identifier: Apache-2.0
// What breaks an interface on a phone and no other spec tries (docs/spec/mobile.md, Phone
// details): the browser's zoom, pressing twice, names nobody expects, a keyboard that takes
// half the window, a turned phone, and controls that only a mouse uncovers.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { closeActive, dropFile, editor, fallbackFileApis } from './helpers'

const PHONE = { width: 390, height: 844 }
test.use({ viewport: PHONE, hasTouch: true })
test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const fitsSideways = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth))
    .toBeLessThanOrEqual(1)

async function openExport(slides: FrameLocator | Locator): Promise<Locator> {
  await slides.locator('.gladoffice-file-menu-trigger').tap()
  await slides.getByRole('menuitem', { name: /^Export / }).tap()
  const dialog = slides.getByRole('dialog', { name: 'Export', exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}

/** every button of the dialog can be brought into view and takes the tap, which is not made */
async function takesTaps(dialog: Locator) {
  for (const button of await dialog.locator('button:enabled:visible').all())
    await button.tap({ trial: true })
}

test('a page and its editors never forbid the zoom of two fingers', async ({ page }) => {
  await page.locator('.create-card.slides').tap()
  await editor(page, 'slides')
  for (const frame of page.frames()) {
    const meta = frame.locator('meta[name="viewport"]')
    for (const content of await meta.evaluateAll((all) =>
      all.map((m) => m.getAttribute('content')),
    ))
      expect(content, frame.url()).not.toMatch(/user-scalable\s*=\s*(no|0)|maximum-scale/i)
  }
})

test('two quick presses on a card open one document', async ({ page }) => {
  await page.locator('.create-card.code').dblclick()
  await editor(page, 'code')
  await expect(page.locator('.tab[role="tab"]')).toHaveCount(1)
  // and what the second press fell on did not open anything over the editor
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('names without a space, of the other direction and of pictures fit the tab and the list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const names = [
    `${'W'.repeat(180)}.txt`,
    `${'مستندطويلجدا'.repeat(12)}.txt`,
    `${'👩‍👩‍👧‍👦'.repeat(20)}.txt`,
    'a\u202Etxt.exe.txt',
  ]
  for (const name of names) {
    await dropFile(page, name, Buffer.from('x'), 'text/plain')
    await editor(page, 'code')
    await fitsSideways(page)
    // the tab's top line pushes half a pixel of the 44 px target under the bar's edge
    await expect(page.locator('.tab-close').last()).toBeInViewport({ ratio: 0.98 })
  }
  // an open file has no Remove in the list
  for (let left = names.length; left > 0; left--) {
    await closeActive(page)
    await expect(page.locator('.tab[role="tab"]')).toHaveCount(left - 1)
  }
  const rows = page.locator('.recent-files li')
  await expect(rows).toHaveCount(names.length)
  await fitsSideways(page)
  for (const row of await rows.all()) {
    await row.scrollIntoViewIfNeeded()
    // what a mouse uncovers is there for a finger
    for (const control of ['.recent-star', '.recent-remove']) {
      const button = row.locator(control)
      await expect(button).toBeInViewport({ ratio: 1 })
      await expect(button).not.toHaveCSS('opacity', '0')
      const box = (await button.boundingBox())!
      expect(Math.min(box.width, box.height), control).toBeGreaterThanOrEqual(24)
    }
  }
})

test('a keyboard that takes half the window leaves the field and the buttons of a dialog in reach', async ({
  page,
}) => {
  await page.locator('.create-card.slides').tap()
  const slides = await editor(page, 'slides')
  await slides.locator('.gladoffice-file-menu-trigger').tap()
  await slides.getByRole('menuitem', { name: /^(Document properties|Properties|Info)/ }).tap()
  const dialog = slides.locator('dialog[open]')
  const field = dialog.locator('input:not([type="checkbox"]), textarea').first()
  await field.tap()
  await expect(field).toBeFocused()
  // a browser that resizes the page for its keyboard (Firefox on Android) does this
  await page.setViewportSize({ width: PHONE.width, height: 420 })
  await expect(field).toBeFocused()
  await field.scrollIntoViewIfNeeded()
  await expect(field).toBeInViewport({ ratio: 1 })
  await takesTaps(dialog)
})

test('a phone turned with a dialog open, and back, keeps every button in reach', async ({
  page,
}) => {
  await page.locator('.create-card.slides').tap()
  const slides = await editor(page, 'slides')
  const dialog = await openExport(slides)
  for (const size of [{ width: PHONE.height, height: PHONE.width }, PHONE]) {
    await page.setViewportSize(size)
    await fitsSideways(page)
    await takesTaps(dialog)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
})
