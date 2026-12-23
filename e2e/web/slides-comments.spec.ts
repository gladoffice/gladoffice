// SPDX-License-Identifier: Apache-2.0
// Comments (docs/spec/editors.md, Comments).
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { closeActive, editor, fallbackFileApis, openFile, repoRoot, saveDownload } from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a comment is posted and deleted in the pane', async ({ page }, testInfo) => {
  test.slow()
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Comments', exact: true }).first().click()
  const pane = frame.locator('[data-comments-panel]')
  await pane.locator('[data-comment-author]').fill('Ada')
  await pane.locator('[data-comment-text]').fill('Check the title')
  await pane.locator('[data-comment-text]').press('ControlOrMeta+Enter')
  await expect(pane.locator('[data-comment]')).toHaveCount(1)
  await expect(pane.locator('[data-comment]').first()).toContainText('Ada')
  await expect(frame.locator('[data-comment-count]').first()).toHaveText('1')
  await expect(frame.locator('[data-comment-badge]')).toHaveCount(1)
  // thumbnails leave the badge out
  await expect(frame.locator('[data-page-thumb] [data-comment-badge]')).toHaveCount(0)

  const saved = await saveDownload(page, testInfo, 'comments.pptx')
  // the deck was saved by the save worker (docs/spec/pptx-mapping.md)
  expect(page.workers().some((w) => /pptxSave/.test(w.url()))).toBe(true)
  await closeActive(page)
  await openFile(page, saved.path)
  const reopened = await editor(page, 'slides')
  await reopened.getByRole('button', { name: 'Comments', exact: true }).first().click()
  const back = reopened.locator('[data-comments-panel] [data-comment]')
  await expect(back).toHaveCount(1)
  await expect(back.first()).toContainText('Check the title')
  await back.first().getByRole('button', { name: 'Delete comment' }).click()
  await expect(back).toHaveCount(0)
  await expect(reopened.locator('[data-comment-badge]')).toHaveCount(0)
})
