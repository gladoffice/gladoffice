// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { tabKey } from './helpers/keyboard'

async function openDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Preferences target</w:t></w:r></w:p>' })
  await dropFile(
    page,
    'Preferences.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toHaveText('Preferences target')
  return { frame, content }
}

test('Docs preferences browser changes units without dirtying document content', async ({
  page,
}) => {
  const { frame, content } = await openDocument(page)
  const before = await content.innerHTML()
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Preferences', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Preferences', exact: true })
  const unit = dialog.getByRole('combobox')
  await expect(unit).toBeFocused()
  // the shared Select: its list holds the five units
  await unit.click()
  await expect(dialog.getByRole('option')).toHaveCount(5)
  await unit.press('Escape')
  await expect(dialog).toBeVisible()
  // picking the unit shown changes nothing, as on a select: start from one no locale defaults to
  for (const value of ['pt', 'mm', 'cm', 'in', 'pi']) {
    await unit.click()
    await dialog.locator(`[role="option"][data-value="${value}"]`).click()
    await expect
      .poll(() =>
        frame
          .locator('body')
          .evaluate(() => localStorage.getItem('gladoffice.docs.measurementUnit')),
      )
      .toBe(value)
  }
  await unit.press(tabKey(page, true))
  // the title bar's × is the first Tab stop, before the unit menu; it is named Close too
  await expect(dialog.getByRole('button', { name: 'Close', exact: true }).first()).toBeFocused()
  await page.keyboard.press(tabKey(page))
  await expect(unit).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Preferences', exact: true }).click()
  await expect(unit).toHaveAttribute('value', 'pi')
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  expect(await content.innerHTML()).toBe(before)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs shortcuts browser filters and restores editor focus', async ({ page }) => {
  const { frame, content } = await openDocument(page)
  await content.click()
  await page.keyboard.press('ControlOrMeta+/')
  const dialog = frame.getByRole('dialog', { name: 'Keyboard Shortcuts', exact: true })
  const search = dialog.getByRole('searchbox', { name: 'Search shortcuts', exact: true })
  await expect(search).toBeFocused()
  await search.fill('F9')
  await expect(dialog.locator('.shortcuts-row')).toHaveCount(2)
  await search.fill('  PAGE BREAK ')
  await expect(dialog.locator('.shortcuts-row')).toHaveCount(1)
  await search.fill('does-not-exist')
  await expect(dialog.locator('.shortcuts-row')).toHaveCount(0)
  await expect(dialog.locator('.shortcuts-empty')).toBeVisible()
  // Escape in a filled search field clears it first in Chromium (the native dialog's
  // close request comes after), so the field is emptied before Escape closes the sheet
  await search.fill('')
  await search.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(content).toBeFocused()
  await page.keyboard.press('ControlOrMeta+/')
  await expect(search).toHaveValue('')
  await expect(dialog.locator('.shortcuts-group')).toHaveCount(7)
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(content).toBeFocused()
  // the status bar's button, the last control before Zoom out, opens it too
  const status = frame.locator('.status-bar')
  await status.locator('[data-shortcuts-button]').click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs AutoCorrect browser saves rules and paste defaults across reopening', async ({
  page,
}) => {
  const { frame, content } = await openDocument(page)
  const open = async () => {
    await frame.getByTestId('ribbon-paste-menu').click()
    await frame.getByRole('menuitem', { name: 'Set Default Paste…', exact: true }).click()
  }
  await open()
  const dialog = frame.getByRole('dialog', { name: 'AutoCorrect Options', exact: true })
  const checks = dialog.getByRole('checkbox')
  // six Word rules and LaTeX equations (docs/spec/equations.md 5)
  await expect(checks).toHaveCount(7)
  await expect(dialog.getByRole('radio')).toHaveCount(3)
  await checks.nth(0).locator('..').click()
  await checks.nth(5).locator('..').click()
  await dialog.getByRole('radio').nth(2).locator('..').click()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  await open()
  await expect(checks.nth(0)).not.toBeChecked()
  await expect(checks.nth(5)).toBeChecked()
  await expect(dialog.getByRole('radio').nth(2)).toBeChecked()
  await dialog.getByRole('button', { name: 'Restore Defaults', exact: true }).click()
  for (let index = 0; index < 5; index++) await expect(checks.nth(index)).toBeChecked()
  await expect(checks.nth(5)).not.toBeChecked()
  await expect(checks.nth(6)).toBeChecked()
  await expect(dialog.getByRole('radio').nth(0)).toBeChecked()
  await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
  await expect(content).toHaveText('Preferences target')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
