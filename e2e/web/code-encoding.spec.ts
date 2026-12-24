// SPDX-License-Identifier: Apache-2.0
// Code & Text's encoding and line-ending pickers (docs/spec/conversions.md, Text
// encodings and line endings).
import { expect, test } from '@playwright/test'
import { decodeTextAs } from '@gladoffice/platform/text'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a GBK text file opens readable and the status bar pickers change the encoding and the line endings', async ({
  page,
}, info) => {
  const text = '城市和人口：东京有三千七百万人。\r\n这是一个简体中文的文本文件。\r\n'
  const gbk = Buffer.from(encodeText(text, 'gb18030', false)!)
  await dropFile(page, 'cities.txt', gbk, 'text/plain')
  const code = await editor(page, 'code')
  await expect(code.locator('.cm-content')).toContainText('东京有三千七百万人')
  const encoding = code.locator('.code-encoding-picker')
  const endings = code.locator('.code-eol-picker')
  await expect(encoding).toHaveText('GBK → UTF-8')
  await expect(encoding).toHaveAttribute('aria-haspopup', 'menu')
  await expect(endings).toHaveText('CRLF')

  // Save with encoding: keep GBK
  await encoding.click()
  const menu = code.locator('.code-status-menu')
  await menu.locator('[data-group="save"] [data-value="gb18030"]').click()
  await expect(encoding).toHaveText('GBK')
  // LF everywhere, an edit Save writes
  await endings.click()
  await menu.locator('[data-value="LF"]').click()
  await expect(endings).toHaveText('LF')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
  // Reopen with encoding is closed while the text has an unsaved edit
  await encoding.click()
  await expect(menu.locator('[data-group="reopen"] [data-value="big5"]')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  const saved = await saveDownload(page, info, 'cities-gbk.txt')
  expect(decodeTextAs(saved.bytes, 'gb18030').text).toBe(text.replace(/\r\n/g, '\n'))
})

test('a Windows-1251 file is read with Reopen with encoding and saved back in it', async ({
  page,
}, info) => {
  const text = 'Привет, мир\r\nОткрыть файл\r\n'
  const bytes = Buffer.from(encodeText(text, 'windows-1251', false)!)
  await dropFile(page, 'hello.txt', bytes, 'text/plain')
  const code = await editor(page, 'code')
  const encoding = code.locator('.code-encoding-picker')
  const menu = code.locator('.code-status-menu')
  await expect(encoding).toHaveText('Western → UTF-8')
  await encoding.click()
  await menu.locator('[data-group="reopen"] [data-value="windows-1251"]').click()
  await expect(code.locator('.cm-content')).toContainText('Открыть файл')
  await encoding.click()
  await menu.locator('[data-group="save"] [data-value="windows-1251"]').click()
  await expect(encoding).toHaveText('Cyrillic')
  const saved = await saveDownload(page, info, 'hello-1251.txt')
  expect([...saved.bytes]).toEqual([...bytes])
})
