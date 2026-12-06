// SPDX-License-Identifier: Apache-2.0
// The image editor's Layers header (docs/spec/image-editor.md, Look › Layers): the blend
// mode takes its own full row, so every mode's name shows in full in the closed field in all
// 21 UI languages, without a smaller font, a wrap or an ellipsis.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

test("every blend mode's name fits the Layers header's blend field in every language", async ({
  page,
}) => {
  test.setTimeout(600_000)
  // a wide window: the bar shows its own language button
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  // a new layer, unlocked, whose blend mode can change
  await root.locator('[data-pe-new-layer]').click()
  const blend = root.locator('[data-pe-layers-head] [role="combobox"][data-pe-blend]')
  await expect(blend).toBeVisible()

  // the UI languages as the bar's language menu lists them (each item's `lang`)
  await page.locator('#language-button').click()
  const items = page.locator('.language-menu [role="menuitemradio"]')
  await expect(items.first()).toBeVisible()
  const langs = await items.evaluateAll((rows) => rows.map((row) => row.getAttribute('lang')!))
  await page.keyboard.press('Escape')
  expect(langs).toHaveLength(21)

  const overflows: string[] = []
  for (const lang of langs) {
    // switched live, as a person does: the language menu, no reload
    await page.locator('#language-button').click()
    await page.locator(`.language-menu [role="menuitemradio"][lang="${lang}"]`).click()
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    await blend.click()
    const values = await root
      .locator('[role="listbox"] [role="option"]')
      .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.value!))
    await page.keyboard.press('Escape')
    expect(values.length, lang).toBeGreaterThan(10)
    for (const value of values) {
      await blend.click()
      await root.locator(`[role="listbox"] [role="option"][data-value="${value}"]`).click()
      await expect(blend).toHaveAttribute('value', value)
      const [scroll, client, text] = await blend
        .locator('.menu-select-value')
        .evaluate((label) => [label.scrollWidth, label.clientWidth, label.textContent] as const)
      if (scroll > client) overflows.push(`${lang} ${value} "${text}": ${scroll} > ${client} px`)
    }
  }
  expect(overflows).toEqual([])
})
