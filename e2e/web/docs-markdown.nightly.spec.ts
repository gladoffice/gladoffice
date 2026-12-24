// SPDX-License-Identifier: Apache-2.0
// Markdown edited as a document in Docs (docs/spec/editors.md, Code & Text): the Markdown
// toolbar and block menu change the file, and Save writes Markdown, not a Word file.
import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.slow()

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a Markdown file edited with the Docs Markdown tools saves as Markdown', async ({
  page,
}, info) => {
  await dropFile(
    page,
    'notes.md',
    Buffer.from('Title\n\nFirst item\n\nLast line\n\n***\n* __kept__\n* as it is\n'),
    'text/markdown',
  )
  await editor(page, 'code')
  await page
    .locator('[data-editor-strip="markdown"]')
    .getByRole('button', { name: 'Edit as a document' })
    .click()
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Last line')
  const style = frame.locator('[data-md-style]')
  // Title → Heading 1 through the block style list
  await content.getByText('Title', { exact: true }).click()
  await style.click()
  await frame.locator('[data-md-toolbar] [role="option"][data-value="heading-1"]').click()
  await expect(content.locator('h1')).toHaveText('Title')
  // First item → a task, then checked
  await content.getByText('First item', { exact: true }).click()
  await frame.locator('[data-md-toolbar] [data-command="md.task-list"]').click()
  await frame.locator('[data-md-toolbar] [data-command="md.task-toggle"]').click()
  await expect(content).toContainText('☑ First item')
  // Last line → moved above the task through the block menu
  await content.getByText('Last line', { exact: true }).click()
  await frame.locator('[data-md-actions]').click()
  await frame.locator('[data-md-block-menu] [data-command="md.move-up"]').click()
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)

  const next = page.waitForEvent('download')
  await content.press('ControlOrMeta+s')
  const download = await next
  expect(download.suggestedFilename()).toBe('notes.md')
  const path = info.outputPath('notes.md')
  await download.saveAs(path)
  // what was not edited is written as the file had it
  expect(await readFile(path, 'utf8')).toBe(
    '# Title\n\nLast line\n\n- [x] First item\n\n***\n* __kept__\n* as it is\n',
  )
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})
