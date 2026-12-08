// SPDX-License-Identifier: Apache-2.0
// The unit inside a number field, as drawn (docs/spec/shell.md, Units inside number fields):
// a letter unit keeps a space's width from the number (12 px), and °, % and × sit against it
// (50%). Measured from the laid-out field and unit, not from the box's CSS variable.
import { expect, test, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the drawn gap between the end of a right-aligned number and its unit, in ems of the unit */
async function gap(field: Locator): Promise<number> {
  return field.evaluate((input) => {
    const style = getComputedStyle(input)
    // a right-aligned number ends at the content box's end
    if (style.textAlign !== 'end' && style.textAlign !== 'right') throw new Error(style.textAlign)
    const numberEnd =
      input.getBoundingClientRect().right -
      parseFloat(style.borderRightWidth) -
      parseFloat(style.paddingRight)
    const unit = document.getElementById(input.getAttribute('aria-describedby')!.split(' ')[0]!)!
    return (
      (unit.getBoundingClientRect().left - numberEnd) /
      // the em of the box, which sets the room (UnitBox's --unit-room)
      parseFloat(getComputedStyle(unit.parentElement!).fontSize)
    )
  })
}

test('a letter unit keeps a space from the number; °, % and × sit against it', async ({ page }) => {
  await page.goto('/#/new/image')
  const root = await editor(page, 'image')
  await expect(root.locator('[data-pe-canvas]')).toBeVisible()
  const opacity = root.locator('[data-pe-opacity-field]')
  await expect(opacity).toBeVisible()
  expect(Math.abs(await gap(opacity))).toBeLessThan(0.1)
  await page.keyboard.press('t')
  const size = root.locator('[data-pe-font-size]')
  await expect(size).toBeVisible()
  const letter = await gap(size)
  expect(letter, String(letter)).toBeGreaterThan(0.15)
  // 0.25em and up to a pixel more: the box rounds the unit's width to whole pixels
  expect(letter, String(letter)).toBeLessThan(0.45)
})
