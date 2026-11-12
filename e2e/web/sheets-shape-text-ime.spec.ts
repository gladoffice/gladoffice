// SPDX-License-Identifier: Apache-2.0
// Enter during IME composition belongs to the input method, not to the sheet's text box
// (docs/spec/quality.md, Web platform).
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

test("Enter while composing in a sheet's text box keeps editing; a plain Enter commits", async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  const grid = frame.locator('canvas[id^="univer-sheet-main-canvas"]')
  await grid.click({ position: { x: 200, y: 120 } })
  await frame.locator('.ribbon-tabs').getByRole('button', { name: 'Insert', exact: true }).click()
  await frame.getByRole('button', { name: 'Text Box', exact: true }).click()
  await frame.locator('.shape-editable').last().dblclick()
  const box = frame.locator('.shape-text-editor')
  await expect(box).toBeFocused()
  await page.keyboard.type('ni')
  // the Enter that picks a candidate: composing, keyCode 229 in Safari and older Chromium
  for (const init of [{ isComposing: true }, { keyCode: 229 }])
    await box.evaluate(
      (node, extra) =>
        node.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...extra }),
        ),
      init,
    )
  await expect(box).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(box).toHaveCount(0)
  await expect(frame.locator('.shape-editable').last()).toContainText('ni')
})
