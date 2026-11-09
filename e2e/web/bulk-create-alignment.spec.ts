// SPDX-License-Identifier: Apache-2.0
// docs/spec/editors.md, Design › Bulk create: File menu and command palette always; the page
// toolbar only once the page has {{fields}}; never on a website or app.
import { expect, test } from '@playwright/test'
import { editor } from './helpers'

for (const mode of ['Design', 'Slides'] as const) {
  test(`${mode} Bulk create is in the File menu and on the toolbar once the page has fields`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`/new/${mode.toLowerCase()}`)
    const frame = await editor(page, mode === 'Slides' ? 'slides' : 'design')
    const bulk = frame.getByRole('button', { name: 'Bulk create', exact: true })
    // no fields on the page: no toolbar button, but File has it
    await expect(bulk).toHaveCount(0)
    await frame.getByRole('button', { name: 'File', exact: true }).click()
    await frame.getByRole('menuitem', { name: 'Bulk create' }).click()
    const dialog = frame.getByRole('dialog', { name: 'Bulk create', exact: true })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText('Add fields to this page first', { exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog).toBeHidden()

    // a text with a field: the toolbar shows the button at the inline end
    await frame.getByRole('button', { name: 'Text', exact: true }).first().click()
    await frame.getByRole('button', { name: 'Add a little body text' }).first().click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('Hello {{Name}}')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await expect(bulk).toBeVisible()
    await expect(bulk).toHaveCSS('cursor', 'pointer')
  })
}

test('Website has no Bulk create', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/new/website')
  const frame = await editor(page, 'design')
  await expect(frame.getByRole('button', { name: 'Bulk create', exact: true })).toHaveCount(0)
  await frame.getByRole('button', { name: 'File', exact: true }).click()
  await expect(frame.getByRole('menuitem', { name: 'Bulk create' })).toHaveCount(0)
})
