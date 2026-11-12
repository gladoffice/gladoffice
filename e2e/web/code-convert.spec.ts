// SPDX-License-Identifier: Apache-2.0
// Code & Text's Save As in another format (docs/spec/conversions.md, Data and subtitle
// conversions).
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a JSON file saves as YAML and reopens as YAML', async ({ page }, info) => {
  await dropFile(
    page,
    'settings.json',
    Buffer.from('{"name": "GladOffice", "tags": ["docs", "sheets"]}\n'),
    'application/json',
  )
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('GladOffice')
  const saved = await saveDownload(page, info, 'settings.yaml', 'yaml')
  expect(saved.download.suggestedFilename()).toBe('settings.yaml')
  expect(saved.bytes.toString('utf8')).toBe('name: GladOffice\ntags:\n  - docs\n  - sheets\n')
  // the tab now edits the YAML file
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('settings.yaml')
  const reopened = await editor(page, 'code')
  await expect(reopened.locator('.cm-content')).toContainText('name: GladOffice')
})

test('an SRT file saves as VTT', async ({ page }, info) => {
  await dropFile(
    page,
    'film.srt',
    Buffer.from('1\r\n00:00:01,000 --> 00:00:02,000\r\n<i>Hello</i>\r\n'),
    'application/x-subrip',
  )
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('Hello')
  const saved = await saveDownload(page, info, 'film.vtt', 'vtt')
  expect(saved.download.suggestedFilename()).toBe('film.vtt')
  expect(saved.bytes.toString('utf8')).toBe(
    'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<i>Hello</i>\n',
  )
})
