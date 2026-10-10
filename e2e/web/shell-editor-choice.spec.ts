// SPDX-License-Identifier: Apache-2.0
// The editor choice for formats two editors open (docs/spec/editors.md, Code & Text):
// Markdown in Code & Text or (phase 6b) Docs; CSV and TSV in Sheets or Code & Text.
import { expect, test } from '@playwright/test'
import { markdownEditors } from '../../apps/web/src/file-kind'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

const markdown = Buffer.from('# Plan\n\nFirst *step*.\n')

test('Markdown opens in the chosen editor', async ({ page }) => {
  await dropFile(page, 'plan.md', markdown, 'text/markdown')
  await editor(page, markdownEditors[0]!)
  if (markdownEditors.length < 2)
    await expect(page.locator('[data-editor-strip="markdown"]')).toHaveCount(0)
})

test('a Markdown tab switches between source and document editing', async ({ page }) => {
  test.skip(!markdownEditors.includes('docs'), 'Docs opens Markdown from phase 6b')
  await dropFile(page, 'plan.md', markdown, 'text/markdown')
  await editor(page, 'code')
  const strip = page.locator('[data-editor-strip="markdown"]')
  await expect(strip).toContainText('Editing the Markdown source.')
  await strip.getByRole('button', { name: 'Edit as a document' }).click()
  await editor(page, 'docs')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(strip).toContainText('Editing Markdown as a document.')
  // the next Markdown file opens where the last one was edited
  await dropFile(page, 'more.md', markdown, 'text/markdown')
  await editor(page, 'docs')
  await page
    .locator('[data-editor-strip="markdown"]')
    .getByRole('button', { name: 'Edit the source' })
    .click()
  await editor(page, 'code')
})

test('a CSV opens in Sheets and switches to text with a table preview', async ({ page }) => {
  await dropFile(
    page,
    'data.csv',
    Buffer.from('Region,Sales\nNorth,"1,200"\nSouth,950\n'),
    'text/csv',
  )
  await editor(page, 'sheets')
  const strip = page.locator('[data-editor-strip="delimited"]')
  await expect(strip).toContainText('Editing the file as a spreadsheet.')
  await strip.getByRole('button', { name: 'Edit as text' }).click()
  const code = await editor(page, 'code')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(code.locator('.cm-content')).toContainText('Region,Sales')
  const preview = code.frameLocator('.code-preview iframe')
  await expect(preview.locator('th').first()).toHaveText('Region')
  // a quoted field keeps its comma
  await expect(preview.locator('td').nth(1)).toHaveText('1,200')
  // and the next CSV opens as text
  await dropFile(page, 'more.csv', Buffer.from('a,b\n1,2\n'), 'text/csv')
  await editor(page, 'code')
})
