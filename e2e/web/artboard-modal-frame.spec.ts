// SPDX-License-Identifier: Apache-2.0
// An artboard modal in Slides' and Design's editor frame keeps Tab inside it: the browser
// contains Tab in a modal <dialog> only within the frame's own document
// (docs/spec/quality.md, Web platform).
import { expect, test, type FrameLocator, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

/** Tab from the last control comes back to the first, Shift+Tab goes the other way, and Escape closes. */
async function keepsTab(dialog: Locator, frame: FrameLocator) {
  await expect(dialog).toBeVisible()
  const controls = dialog.locator(
    'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
  )
  const first = controls.first()
  const last = controls.last()
  await last.focus()
  await last.press('Tab')
  await expect(first).toBeFocused()
  await first.press('Shift+Tab')
  await expect(last).toBeFocused()
  await last.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(frame.locator('dialog[open]')).toHaveCount(0)
}

test('an artboard modal keeps Tab inside the editor frame (Slides, Insert table)', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-open-table-dialog]').click()
  await keepsTab(frame.getByRole('dialog', { name: 'Insert table' }), frame)
})

test('an artboard modal keeps Tab inside the editor frame (Design, Resize design)', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'New Design', exact: true }).click()
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Resize design', exact: true }).click()
  await keepsTab(frame.getByRole('dialog', { name: 'Resize design' }), frame)
})
