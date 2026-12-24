// SPDX-License-Identifier: Apache-2.0
// Code & Text's Save As in another format (docs/spec/conversions.md, Data and subtitle
// conversions).
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a JSON file saves as a YAML copy that opens as YAML', async ({ page }, info) => {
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
  // a copy: the tab keeps its JSON (docs/spec/shell.md, Save as type), and the YAML opens
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('settings.json')
  await dropFile(page, 'settings.yaml', saved.bytes, 'application/yaml')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('settings.yaml')
  const reopened = await editor(page, 'code')
  await expect(reopened.locator('.cm-content')).toContainText('name: GladOffice')
})

test('an SRT file saves as VTT', async ({ page }, info) => {
  // it opens in the Subtitle editor unless Open with said Code & Text (subtitles.md, 9)
  await page.evaluate(() => localStorage.setItem('gladoffice.shell.openWith:subtitles', 'code'))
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

test('a JSON file saved as CSV writes a copy and the tab keeps its JSON', async ({
  page,
}, info) => {
  await dropFile(
    page,
    'people.json',
    Buffer.from('[{"name": "Ada", "age": 36}, {"name": "Alan", "age": 41}]\n'),
    'application/json',
  )
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('Ada')
  const saved = await saveDownload(page, info, 'people.csv', 'csv')
  expect(saved.download.suggestedFilename()).toBe('people.csv')
  expect(saved.bytes.toString('utf8')).toBe('name,age\nAda,36\nAlan,41\n')
  // CSV drops the value types: the copy is written and the tab stays on the JSON file
  // (docs/spec/conversions.md, 5)
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('people.json')
  const kept = await editor(page, 'code')
  await expect(kept.locator('.cm-content')).toContainText('"age": 36')
  const again = await saveDownload(page, info, 'people-again.json')
  expect(again.download.suggestedFilename()).toBe('people.json')
  expect(again.bytes.toString('utf8')).toContain('"name": "Ada"')
})
