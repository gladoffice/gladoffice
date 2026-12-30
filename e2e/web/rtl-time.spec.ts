// SPDX-License-Identifier: Apache-2.0
// What runs with time runs left to right in a right-to-left interface too: the score and the
// piano (docs/spec/music/score-model.md).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => localStorage.setItem('gladoffice.ui.language', 'ar'))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
})

test('the score and the piano run left to right in the Arabic interface', async ({ page }) => {
  await page.locator('.create-card[data-kind="music"]').click()
  const music = await editor(page, 'music')
  const system = music.locator('.music-system').first()
  const number = system.locator('.music-bar-number').first()
  await expect(number).toBeVisible({ timeout: 60_000 })
  // a clef, a notehead or a word drawn from its x stands to the right of it
  const behind = await system.locator('.music-system-svg svg text').evaluateAll((texts) =>
    (texts as SVGTextElement[])
      .filter((t) => t.textContent && (t.getAttribute('text-anchor') ?? 'start') === 'start')
      .map((t) => {
        const box = t.getBBox()
        return box.x + box.width / 2 - Number(t.getAttribute('x'))
      }),
  )
  expect(behind.length).toBeGreaterThan(5)
  expect(behind.filter((d) => d < 0)).toEqual([])
  // a bar's number stands at the start of its bar
  const inset = await number.evaluate((button) => {
    const range = document.createRange()
    range.selectNodeContents(button)
    return range.getBoundingClientRect().left - button.getBoundingClientRect().left
  })
  expect(inset).toBeLessThan(10)

  await music.locator('[data-command="music.pianoKeyboard"]').click()
  const key = (pitch: number) => music.locator(`.music-piano-key[data-pitch="${pitch}"]`)
  await expect(key(60)).toBeInViewport()
  const x = async (pitch: number) => (await key(pitch).boundingBox())!.x
  expect(await x(61)).toBeGreaterThan(await x(60))
  expect(await x(62)).toBeGreaterThan(await x(61))
})
