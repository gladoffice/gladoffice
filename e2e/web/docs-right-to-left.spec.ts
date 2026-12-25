// SPDX-License-Identifier: Apache-2.0
// What only a browser lays out: the order of a typed right-to-left line once its paragraph is
// drawn again (docs/spec/docs-direction-controls-ui.md, Runs by script), and where the keys go
// after a choice from a ribbon menu (docs/spec/docs-ribbon-ui.md).
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

async function openEmpty(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    'Empty.docx',
    Buffer.from(await buildDocx({ bodyXml: '<w:p/>' })),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const text = frame.locator('.ProseMirror').first()
  await text.click()
  await expect(text).toBeFocused()
  return { frame, text }
}

test('a typed Arabic line with a Latin word keeps its order after Enter', async ({ page }) => {
  const { text } = await openEmpty(page)
  await page.keyboard.type('العقد مع ABC بقيمة 1500 جنيه')
  const line = text.locator('p').first()
  const lefts = () =>
    line.evaluate((paragraph) => {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
      const found: number[] = []
      while (walker.nextNode()) {
        const node = walker.currentNode as Text
        for (const word of ['العقد', 'ABC', '1500', 'جنيه']) {
          const at = node.data.indexOf(word)
          if (at < 0) continue
          const range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + word.length)
          found.push(Math.round(range.getBoundingClientRect().left))
        }
      }
      return found
    })
  const falling = (at: number[]) => at.length === 4 && at.every((x, i) => i === 0 || x < at[i - 1]!)
  await expect.poll(async () => falling(await lefts())).toBe(true)
  await page.keyboard.press('Enter')
  await expect(text.locator('p')).toHaveCount(2)
  await expect.poll(async () => falling(await lefts())).toBe(true)
})

test('after a choice from a ribbon menu by keyboard the next letters go into the text', async ({
  page,
}) => {
  const { frame, text } = await openEmpty(page)
  const trigger = frame.locator('[data-paragraph-menu="spacing"]')
  await trigger.focus()
  await page.keyboard.press('Enter')
  const choice = frame.locator('.spacing-menu button').first()
  await expect(choice).toBeVisible()
  await choice.focus()
  await page.keyboard.press('Enter')
  await expect(choice).toBeHidden()
  await expect(text).toBeFocused()
  await page.keyboard.type('typed')
  await expect(text).toContainText('typed')
})
