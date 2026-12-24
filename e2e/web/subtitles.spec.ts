// SPDX-License-Identifier: Apache-2.0
// The Subtitle editor (docs/spec/subtitles.md, 9).
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

// a coordinate line and a line end of its own, which only a whole rewrite would touch
const FILM =
  '1\r\n00:00:01,000 --> 00:00:02,000 X1:10 X2:20 Y1:30 Y2:40\r\n<i>Hello</i>\r\n\r\n' +
  '2\r\n00:00:03,000 --> 00:00:04,000\r\nthere\r\n'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'film.srt', Buffer.from(FILM), 'application/x-subrip')
})

test('opens an SRT, edits a cue and saves only that', async ({ page }, info) => {
  const root = await editor(page, 'subtitles')
  await root.locator('[data-su-cue]').nth(1).click()
  const text = root.locator('[data-command="cue.text"]')
  await expect(text).toHaveValue('there')
  await text.fill('there, world')
  await expect(root.locator('[data-su-cue]').nth(1)).toContainText('there, world')
  const saved = await saveDownload(page, info, 'film.srt', 'srt')
  expect(saved.bytes.toString('utf8')).toBe(FILM.replace('there', 'there, world'))
})

test('Save As in LRC names what it loses before the file', async ({ page }, info) => {
  const root = await editor(page, 'subtitles')
  const saving = saveDownload(page, info, 'film.lrc', 'lrc')
  const question = root.locator('[data-su-dialog="losses"]')
  await expect(question).toContainText('italic, bold and underline')
  await question.locator('[data-su-action]').click()
  expect((await saving).bytes.toString('utf8')).toContain('[00:01.00]Hello')
})
