// SPDX-License-Identifier: Apache-2.0
// The editor choice for Markdown files (docs/spec/editors.md, Code & Text): Code & Text
// edits the source; Docs, once it opens Markdown (phase 6b), edits it as a document.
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
  if (markdownEditors.length < 2) await expect(page.locator('[data-markdown-strip]')).toHaveCount(0)
})

test('a Markdown tab switches between source and document editing', async ({ page }) => {
  test.skip(!markdownEditors.includes('docs'), 'Docs opens Markdown from phase 6b')
  await dropFile(page, 'plan.md', markdown, 'text/markdown')
  await editor(page, 'code')
  const strip = page.locator('[data-markdown-strip]')
  await expect(strip).toContainText('Editing the Markdown source.')
  await strip.getByRole('button', { name: 'Edit as a document' }).click()
  await editor(page, 'docs')
  await expect(page.locator('.tab')).toHaveCount(1)
  await expect(strip).toContainText('Editing Markdown as a document.')
  // the next Markdown file opens where the last one was edited
  await dropFile(page, 'more.md', markdown, 'text/markdown')
  await editor(page, 'docs')
  await page
    .locator('[data-markdown-strip]')
    .getByRole('button', { name: 'Edit the source' })
    .click()
  await editor(page, 'code')
})
