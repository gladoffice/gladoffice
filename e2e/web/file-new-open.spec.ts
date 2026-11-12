// SPDX-License-Identifier: Apache-2.0
// File › New and Open with (docs/spec/shell.md, Shared editor File menu › New and Open
// with): a new document of the tab's kind, and the editor chosen for a format two open.
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, fileMenuItem } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const NEW = /^New(?! from)/

test('File New opens a new document in Docs and Code & Text', async ({ page }) => {
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const docs = await editor(page, 'docs')
  // a browser keeps Ctrl+N: the item lists no key (Keys a browser keeps)
  await docs.locator('.gladoffice-file-menu-trigger').click()
  await expect(docs.getByRole('menuitem', { name: NEW })).not.toContainText(/Ctrl|⌘/)
  await expect(docs.getByRole('menuitem', { name: /^New from template/ })).toHaveCount(0)
  await docs.getByRole('menuitem', { name: NEW }).click()
  await expect(page.locator('.tab')).toHaveCount(2)
  await editor(page, 'docs')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Untitled')

  await page.getByRole('button', { name: 'GladOffice home' }).click()
  await page.getByRole('link', { name: 'New Text', exact: true }).click()
  await editor(page, 'code')
  await expect(page.locator('.tab')).toHaveCount(3)
  await fileMenuItem(page, NEW)
  await expect(page.locator('.tab')).toHaveCount(4)
  await editor(page, 'code')
  await expect(page.locator('.editor-page[data-editor-kind="code"]')).toHaveCount(2)
})

test('Open with opens a recent CSV in Code & Text and remembers it', async ({ page }) => {
  await dropFile(page, 'data.csv', Buffer.from('Region,Sales\nNorth,1200\n'), 'text/csv')
  await editor(page, 'sheets')
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const file = page.locator('.recent-file', { hasText: 'data.csv' })
  await file.click({ button: 'right' })
  const menu = page.getByRole('menu', { name: 'data.csv' })
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Open with Spreadsheet',
    'Open with Code & Text',
  ])
  await menu.getByRole('menuitem', { name: 'Open with Code & Text' }).click()
  // the open Sheets tab reopens in Code & Text in its place
  const code = await editor(page, 'code')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(code.locator('.cm-content')).toContainText('Region,Sales')
  expect(await page.evaluate(() => localStorage.getItem('gladoffice-delimited-editor'))).toBe(
    'code',
  )
  // the next CSV opens there too, and File › Open with offers Sheets back
  await dropFile(page, 'more.csv', Buffer.from('a,b\n1,2\n'), 'text/csv')
  const more = await editor(page, 'code')
  await more.locator('.gladoffice-file-menu-trigger').click()
  await more.getByRole('menuitem', { name: 'Open with' }).click()
  await expect(more.getByRole('menuitemcheckbox', { name: 'Code & Text' })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await more.getByRole('menuitemcheckbox', { name: 'Spreadsheet' }).click()
  await editor(page, 'sheets')
  await expect(page.locator('.tab')).toHaveCount(2)
})

test('File Open with switches a Markdown tab to Docs', async ({ page }) => {
  await dropFile(page, 'plan.md', Buffer.from('# Plan\n\nFirst step.\n'), 'text/markdown')
  const code = await editor(page, 'code')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: 'Open with' }).click()
  await code.getByRole('menuitemcheckbox', { name: 'Document' }).click()
  await editor(page, 'docs')
  await expect(page.locator('.tab')).toHaveCount(1)
  // a plain text file also opens in Docs (docs/spec/conversions.md, PDF): Open with lists it
  await dropFile(page, 'notes.txt', Buffer.from('notes'), 'text/plain')
  const text = await editor(page, 'code')
  await text.locator('.gladoffice-file-menu-trigger').click()
  await text.getByRole('menuitem', { name: 'Open with' }).click()
  await expect(text.getByRole('menuitemcheckbox', { name: 'Document' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // a style sheet has one editor: no Open with
  await dropFile(page, 'site.css', Buffer.from('body { margin: 0 }\n'), 'text/css')
  const css = await editor(page, 'code')
  await css.locator('.gladoffice-file-menu-trigger').click()
  await expect(css.getByRole('menuitem', { name: 'Open with' })).toHaveCount(0)
})
