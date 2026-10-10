// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'
import { dropFile, editor, fallbackFileApis } from './helpers'

test('Markdown Word conversion uses image alt text without contacting remote hosts', async ({
  page,
}) => {
  const foreign: string[] = []
  await page.route('https://remote-image.invalid/**', (route) => {
    foreign.push(route.request().url())
    return route.abort()
  })
  await fallbackFileApis(page)
  await page.goto('/')
  const inlineImage = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 10
    canvas.getContext('2d')!.fillRect(0, 0, 10, 10)
    return canvas.toDataURL('image/png')
  })
  await dropFile(
    page,
    'local-conversion.md',
    Buffer.from(
      `# Local conversion\n\n![Remote image label](https://remote-image.invalid/image.png)\n\n![Local image](${inlineImage})\n`,
    ),
    'text/markdown',
  )
  const code = await editor(page, 'code')
  const download = page.waitForEvent('download')
  await code.locator('.gladoffice-file-menu-trigger').click()
  await code.getByRole('menuitem', { name: /^Export as Word…/ }).click()
  const file = await download
  const zip = await JSZip.loadAsync(await readFile(await file.path()))
  const xml = await zip.file('word/document.xml')!.async('string')
  expect(xml).toContain('Remote image label')
  expect(xml.match(/<w:drawing>/g)).toHaveLength(1)
  expect(foreign).toEqual([])
})
