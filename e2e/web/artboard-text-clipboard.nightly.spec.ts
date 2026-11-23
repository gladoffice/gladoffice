// SPDX-License-Identifier: Apache-2.0
// The text menu's clipboard entries in a text box being edited (contextMenu.ts,
// openTextMenu): Select all, Cut, Copy and Paste through the browser's own commands and
// the system clipboard, and a key typed on a selected text box replacing its text. Chromium
// (clipboard permissions); jsdom has neither execCommand nor a clipboard.
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

// skipped before its context is made: Firefox and WebKit refuse these permission names
test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'clipboard permissions are Chromium only',
)
test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
})

const canvas = '[data-artboard-page]:not([data-page-thumb] *)'

test('the text menu selects all, cuts, copies and pastes the text being edited', async ({
  page,
}) => {
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
  await frame.getByRole('button', { name: 'Add a heading' }).first().click()
  await page.keyboard.press('Escape')
  // a typed key on the selected box replaces its text
  await page.keyboard.type('Plain words')
  const editing = frame.locator('[contenteditable="true"]')
  await expect(editing).toHaveText('Plain words')
  // a right-click moves the caret to the pointer, unless it lands on the selection: `atEnd`
  // right-clicks past the end of the text, so a paste goes there
  const menu = async (name: RegExp, atEnd = false) => {
    const box = atEnd ? await editing.boundingBox() : null
    await editing.click({
      button: 'right',
      ...(box ? { position: { x: box.width - 2, y: box.height / 2 } } : {}),
    })
    await frame.getByRole('menuitem', { name }).click()
    await expect(frame.getByRole('menuitem')).toHaveCount(0)
  }
  await menu(/^Select all/)
  await menu(/^Cut/)
  await expect(editing).toHaveText('')
  await menu(/^Paste/)
  await expect(editing).toHaveText('Plain words')
  await menu(/^Select all/)
  await menu(/^Copy/)
  await expect(editing).toHaveText('Plain words')
  await page.keyboard.press('End')
  await menu(/^Paste/, true)
  await expect(editing).toHaveText('Plain wordsPlain words')
  await page.keyboard.press('Escape')
  await expect(frame.locator(`${canvas} [data-el-type="text"]`).last()).toContainText(
    'Plain wordsPlain words',
  )
})
