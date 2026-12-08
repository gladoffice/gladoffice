// SPDX-License-Identifier: Apache-2.0
// The shell's library windows' heading (docs/spec/gallery-frame.md, The frame; libraries.md, 3):
// the mode dropdown's open list is the shared menu, as in the shell, though it is drawn inside
// the artboard reset; and the dialog's close button never covers the heading's controls.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { featureSvg } from './helpers'

const LIBRARIES = ['image-lib', ...(featureSvg ? ['svg-lib'] : []), 'sound-lib']

/** the shared menu's look: the open list's and its chosen row's box and fill */
async function menuLook(list: Locator) {
  const row = list.locator('[role="option"][aria-selected="true"]')
  await expect(row).toBeVisible()
  const box = (element: Element) => {
    const style = getComputedStyle(element)
    return {
      padding: style.padding,
      borderWidth: style.borderTopWidth,
      borderRadius: style.borderTopLeftRadius,
      background: style.backgroundColor,
    }
  }
  return { list: await list.evaluate(box), row: await row.evaluate(box) }
}

async function language(page: Page, lang: string) {
  await page.addInitScript((value) => localStorage.setItem('gladoffice.ui.language', value), lang)
}

test('the library mode list is the shared menu, as in the shell', async ({ page }) => {
  await language(page, 'en')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/settings')
  // in the dialog: Home's recent sort behind it is a Select too
  const shellSelect = page.locator('#settings-dialog .gladoffice-select [role="combobox"]').first()
  await shellSelect.click()
  const shared = await menuLook(page.locator('.menu-select-drop').first())
  await page.keyboard.press('Escape')
  for (const route of LIBRARIES) {
    await page.goto(`/#/${route}`)
    const dialog = page.locator('#library-dialog')
    await dialog.locator('[data-library-mode] [role="combobox"]').click()
    expect(await menuLook(dialog.locator('[data-library-mode] .menu-select-drop')), route).toEqual(
      shared,
    )
    await page.keyboard.press('Escape')
  }
})

for (const [lang, width] of [
  ['en', 1440],
  ['en', 640],
  ['en', 390],
  // the longest New file of the 21 languages
  ['fr', 390],
  // right to left: the close button at the start
  ['ar', 1440],
] as const) {
  test(`the close button covers no heading control (${lang}, ${width} px)`, async ({ page }) => {
    await language(page, lang)
    await page.setViewportSize({ width, height: 900 })
    for (const route of LIBRARIES) {
      await page.goto(`/#/${route}`)
      const dialog = page.locator('#library-dialog')
      await expect(dialog.locator('[data-library-mode] [role="combobox"]')).toBeVisible()
      const close = (await dialog.locator('[data-close]').boundingBox())!
      const controls = dialog.locator('[data-library-mode], [data-library-switch]')
      for (const control of await controls.all()) {
        const box = (await control.boundingBox())!
        const apart =
          box.x >= close.x + close.width ||
          box.x + box.width <= close.x ||
          box.y >= close.y + close.height ||
          box.y + box.height <= close.y
        expect(apart, `${route}: ${JSON.stringify({ box, close })}`).toBe(true)
      }
    }
  })
}
