// SPDX-License-Identifier: Apache-2.0
// The image editor's Layers header (docs/spec/image-editor.md, Look › Layers): the blend
// mode takes its own full row, so every mode's name shows in full in the closed field in all
// 21 UI languages, without a smaller font, a wrap or an ellipsis.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

/** the image editor's own strings for a menu item's `lang` (zh-CN is zh, de-DE de, zh-TW stays) */
async function editorStrings(htmlLang: string): Promise<Record<string, string>> {
  const code = htmlLang === 'zh-TW' ? 'zh-TW' : htmlLang.split('-')[0]!
  const module = (await import(`../../packages/image-editor/src/locales/${code}.ts`)) as {
    default?: Record<string, string>
    en?: Record<string, string>
  }
  return (module.default ?? module.en)!
}

/** a blend option's key: normal → blendNormal, passThrough → blendPassThrough */
const blendKey = (value: string) => `blend${value[0]!.toUpperCase()}${value.slice(1)}`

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
  const blend = root.locator('[data-pe-layers-head] [data-pe-blend]')
  await expect(blend).toBeVisible()
  const rows = root.locator('[data-pe-layers-head] .menu-select-drop [role="option"]')

  // the UI languages as the bar's language menu lists them (each item's `lang`)
  await page.locator('#language-button').click()
  const items = page.locator('.language-menu [role="menuitemradio"]')
  await expect(items.first()).toBeVisible()
  const langs = await items.evaluateAll((rows) => rows.map((row) => row.getAttribute('lang')!))
  await page.keyboard.press('Escape')
  expect(langs).toHaveLength(21)

  const overflows: string[] = []
  /**
   * switched live, as a person does: the language menu, no reload; then the editor's own
   * dictionary has arrived: every blend option reads as that language's strings say
   */
  async function speak(lang: string) {
    await page.locator('#language-button').click()
    await page.locator(`.language-menu [role="menuitemradio"][lang="${lang}"]`).click()
    await expect(page.locator('html')).toHaveAttribute('lang', lang)
    const strings = await editorStrings(lang)
    await blend.click()
    await expect(rows.first()).toBeVisible()
    const values = await rows.evaluateAll((list) => list.map((row) => row.dataset.value!))
    await expect(rows).toHaveText(values.map((value) => strings[blendKey(value)]!))
    await page.keyboard.press('Escape')
    return values
  }
  /**
   * picks `value` and notes its name when it overflows the closed field: the name's width in
   * the field's font against the value's box beside the chevron (it would end in an ellipsis)
   */
  async function measure(lang: string, value: string) {
    await blend.click()
    await rows.and(root.locator(`[data-value="${value}"]`)).click()
    await expect(blend).toHaveAttribute('value', value)
    const [need, room, text] = await blend.evaluate((field) => {
      const shown = field.querySelector<HTMLElement>('.menu-select-value')!
      const pen = document.createElement('canvas').getContext('2d')!
      pen.font = getComputedStyle(shown).font
      const name = shown.textContent!
      return [
        Math.ceil(pen.measureText(name).width),
        Math.floor(shown.getBoundingClientRect().width),
        name,
      ] as const
    })
    if (need > room) overflows.push(`${lang} ${value} "${text}": ${need} > ${room} px`)
  }

  // every mode a layer offers
  for (const lang of langs) {
    const values = await speak(lang)
    expect(values.length, lang).toBeGreaterThan(10)
    for (const value of values) await measure(lang, value)
  }

  // Pass through, which only a group offers: the layer becomes a group (Ctrl+G, the focus off
  // the field, which keeps its keys as a select did), the active layer
  await blend.blur()
  await page.keyboard.press('Control+g')
  await expect(root.locator('[data-pe-layer-kind="group"]')).toHaveCount(1)
  await expect(blend).toHaveAttribute('value', 'passThrough')
  for (const lang of langs) {
    await speak(lang)
    await measure(lang, 'passThrough')
  }
  expect(overflows).toEqual([])
})
