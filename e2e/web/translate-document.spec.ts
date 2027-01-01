// SPDX-License-Identifier: Apache-2.0
// Translate document (docs/spec/translate-document.md) with a scripted provider: its translation
// of a text is the text in capitals, its marks kept.
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { configureProvider } from './agent-helpers'
import { openRibbonTab, revealRibbonControl } from './docs-ribbon-helpers'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { cell } from './sheets-helpers'
import { fill, ribbonControl } from './sheets-nightly-helpers'

test.use({ serviceWorkers: 'block' })
test.slow()

const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** The provider; `requests` has the texts of each request. */
async function capitalsProvider(page: Page) {
  const requests: string[][] = []
  await page.route('https://api.anthropic.com/v1/messages', (route) => {
    const body = route.request().postData() ?? ''
    const { messages } = JSON.parse(body) as {
      messages: { content: string | { type: string; text?: string }[] }[]
    }
    const content = messages[0]!.content
    const asked =
      typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('')
    // the test of a new key asks for no translation
    const texts = asked.startsWith('[')
      ? (JSON.parse(asked) as { id: string; text: string }[])
      : undefined
    if (texts) requests.push(texts.map(({ text }) => text))
    const text = texts
      ? JSON.stringify(texts.map((each) => ({ id: each.id, text: each.text.toUpperCase() })))
      : 'Hi'
    return route.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        id: 'msg',
        type: 'message',
        role: 'assistant',
        content: [{ type: 'text', text }],
        stop_reason: 'end_turn',
      }),
    })
  })
  await configureProvider(page)
  return requests
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('Docs: a document is translated into a copy with its formatting', async ({ page }) => {
  const requests = await capitalsProvider(page)
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t xml:space="preserve">Read the </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>manual</w:t></w:r><w:r><w:t xml:space="preserve"> first</w:t></w:r></w:p>',
  })
  await dropFile(page, 'Guide.docx', Buffer.from(bytes), MIME)
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Read the manual first')
  const tabs = page.locator('.tab[role=tab]')
  const before = await tabs.count()
  await openRibbonTab(frame, 'review')
  const translate = frame.locator('[data-command="review.translate"]')
  await revealRibbonControl(frame, translate)
  await translate.click()
  await frame.locator('[data-command="review.translate-document"]').click()
  await frame.locator('[data-translate-start]').click()

  // the copy opens in a tab of its own, with nothing to report
  await expect(tabs).toHaveCount(before + 1)
  const copy = (await editor(page, 'docs')).locator('.editor-scroll .tiptap')
  await expect(copy).toContainText('READ THE MANUAL FIRST')
  await expect(copy.locator('strong')).toHaveText('MANUAL')
  expect(requests).toEqual([['<1>Read the </1><2>manual</2><3> first</3>']])

  // the original stays as it was
  await tabs.nth(before - 1).click()
  const original = (await editor(page, 'docs')).locator('.editor-scroll .tiptap')
  await expect(original).toContainText('Read the manual first')
})

test('Sheets: a workbook is translated in place, what is compared stays, and one Undo takes it back', async ({
  page,
}) => {
  await capitalsProvider(page)
  // not newSheet, whose reload loses the key, kept in memory only
  await page.locator('.create-card.sheets').click()
  const frame = await editor(page, 'sheets')
  await fill(frame, 'A1', [
    ['Task', 'State'],
    ['Paint', 'open'],
    ['Total', { f: '=COUNTIF(B2:B2,"open")' }],
  ])
  await expect.poll(() => cell(frame, 'B3')).toBe(1)

  await frame.locator('[data-command="tab.Review"]').click()
  await (await ribbonControl(frame, 'ribbon.menu:appTranslate')).click()
  await frame.locator('[data-command="ribbon.menu:appTranslate/document"]').click()
  const dialog = frame.locator('dialog.translate-document')
  await dialog.locator('input[type="radio"]').nth(1).check()
  await dialog.locator('[data-translate-start]').click()
  await expect(dialog.locator('[data-translate-done]')).toBeVisible()
  await expect(dialog.locator('li')).toContainText(['open'])
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => cell(frame, 'A2')).toBe('PAINT')
  expect(await cell(frame, 'B2')).toBe('open')
  await expect.poll(() => cell(frame, 'B3')).toBe(1)

  await frame.locator('[data-command="quick.undo"]').click()
  await expect.poll(() => cell(frame, 'A2')).toBe('Paint')
  expect(await cell(frame, 'A1')).toBe('Task')
})

test('Slides: a deck is translated in place, and one Undo takes it back', async ({ page }) => {
  await capitalsProvider(page)
  await page.locator('.create-card.slides').click()
  const frame = await editor(page, 'slides')
  const slide = frame.locator('[data-slide-rail] [data-page-thumb]').first()
  await frame
    .locator('[data-artboard-page]:not([data-page-thumb] *) [data-prompt]')
    .first()
    .dblclick()
  await page.keyboard.type('Annual report')
  await page.keyboard.press('Control+Enter')
  await page.keyboard.type('Fiscal year')
  await page.keyboard.press('Escape')
  await expect(slide).toContainText('Fiscal year')
  // the first Escape ends the typing, the next the selection: the slide's own toolbar comes back
  await page.keyboard.press('Escape')

  await frame.locator('[data-slide-review]').click()
  await frame.locator('[data-translate-document]:visible').click()
  const dialog = frame.locator('dialog.translate-document')
  await dialog.locator('input[type="radio"]').nth(1).check()
  await dialog.locator('[data-translate-start]').click()
  await expect(dialog.locator('[data-translate-done="2"]')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(slide).toContainText('ANNUAL REPORT')
  await expect(slide).toContainText('FISCAL YEAR')

  await frame.getByRole('button', { name: /^Undo/ }).first().click()
  await expect(slide).toContainText('Annual report')
  await expect(slide).toContainText('Fiscal year')
})
