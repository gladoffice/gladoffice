// SPDX-License-Identifier: Apache-2.0
// Keys that wait with the click before them (docs/spec/docs-browser-entry.md).
import { expect, test } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

test('Docs keys pressed after a click on a busy page edit where the click was', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the others lose input, or hang, in a synchronous request')
  const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = Buffer.from(await buildDocx({ bodyXml: p('First') + p('Second') }))
  await dropFile(page, 'Busy.docx', bytes, DOCX)
  const doc = (await editor(page, 'docs')).locator('.editor-scroll .tiptap')
  const paragraphs = doc.locator('p')
  await paragraphs.nth(0).click()
  await page.keyboard.press('End')
  await page.keyboard.type('!')
  await expect(paragraphs.nth(0)).toHaveText('First!')
  // past the end of the line
  const { x, y, width, height } = (await paragraphs.nth(1).boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)

  // the page waits for a synchronous request, so the click and the keys queue up behind it
  let answer = () => Promise.resolve()
  const held = new Promise<void>((resolve) => {
    void page.route('**/held', (route) => {
      answer = () => route.fulfill({ body: '' })
      resolve()
    })
  })
  await doc.evaluate(() => {
    setTimeout(() => {
      const request = new XMLHttpRequest()
      request.open('GET', '/held', false)
      request.send()
    })
  })
  await held
  const input = [
    page.mouse.down(),
    page.mouse.up(),
    page.keyboard.press('Enter'),
    page.keyboard.press('x'),
  ]
  await answer()
  await Promise.all(input)
  await expect(paragraphs).toHaveText(['First!', 'Second', 'x'])
})
