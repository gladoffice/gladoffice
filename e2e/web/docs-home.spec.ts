// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

async function openHome(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:pPr><w:jc w:val="center"/></w:pPr>' +
      '<w:r><w:rPr><w:b/><w:i/><w:color w:val="123456"/></w:rPr>' +
      '<w:t>Original Home content</w:t></w:r></w:p>',
  })
  await dropFile(
    page,
    'Home.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  await expect(frame.locator('.editor-scroll .tiptap')).toContainText('Original Home content')
  return frame
}

test('Docs Home clears character formatting and restores it with Undo and Redo', async ({
  page,
}) => {
  const frame = await openHome(page)
  const content = frame.locator('.editor-scroll .tiptap')
  const paragraph = content.locator('p').first()
  await expect(content.locator('strong')).toContainText('Original Home content')
  await expect(content.locator('em')).toContainText('Original Home content')
  await expect(paragraph).toHaveCSS('text-align', 'center')
  await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await page.locator('#language-button').focus()
  await frame.getByRole('button', { name: 'Select All', exact: true }).click()
  await expect
    .poll(() =>
      content.evaluate((element) => {
        // WebKit includes paragraph separators at the end of a DOM selection.
        return element.ownerDocument.getSelection()?.toString().replace(/\n+$/, '')
      }),
    )
    .toBe('Original Home content')
  await frame.getByRole('button', { name: 'Clear All Formatting', exact: true }).click()
  await expect(content.locator('strong, em')).toHaveCount(0)
  await expect(paragraph).toHaveCSS('text-align', 'center')
  await expect(content).toHaveText('Original Home content')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('strong')).toContainText('Original Home content')
  await expect(content.locator('em')).toContainText('Original Home content')
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(content.locator('strong, em')).toHaveCount(0)
  await expect(paragraph).toHaveCSS('text-align', 'center')
})

test('Docs Home opens Styles, finds and replaces text, and selects the document', async ({
  page,
}) => {
  const frame = await openHome(page)
  const content = frame.locator('.editor-scroll .tiptap')
  const styles = frame.getByRole('button', { name: 'Styles Pane', exact: true })
  await styles.click()
  await expect(frame.locator('.styles-pane')).toBeVisible()
  await expect(styles).toHaveAttribute('aria-pressed', 'true')
  await styles.click()
  await expect(frame.locator('.styles-pane')).toHaveCount(0)
  await expect(styles).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  const editing = frame.locator('.rb-editing')
  await editing.getByRole('button', { name: 'Find', exact: true }).click()
  const find = frame.locator('.find-panel')
  await find.getByRole('textbox', { name: 'Find', exact: true }).fill('Original')
  await expect(find.locator('.find-count')).toHaveText('1/1')
  await editing.getByRole('button', { name: 'Replace', exact: true }).click()
  await find.getByRole('textbox', { name: 'Replace with', exact: true }).fill('Revised')
  await find.getByRole('button', { name: 'Replace All', exact: true }).click()
  await expect(content).toContainText('Revised Home content')
  await find.locator('.find-close').click()
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toContainText('Original Home content')
  await editing.getByRole('button', { name: 'Select All', exact: true }).click()
  await page.keyboard.type('Selected replacement')
  await expect(content).toHaveText('Selected replacement')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toHaveText('Original Home content')
})

test('Docs explicit font size survives a pending step and subsequent typing', async ({ page }) => {
  const frame = await openHome(page)
  const content = frame.locator('.editor-scroll .tiptap')
  await content.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ArrowRight')
  expect(
    await content.evaluate((element) => {
      const selection = element.ownerDocument.getSelection()!
      const prefix = element.ownerDocument.createRange()
      prefix.selectNodeContents(element)
      prefix.setEnd(selection.focusNode!, selection.focusOffset)
      return prefix.toString()
    }),
  ).toBe('Original Home content')
  await frame
    .getByRole('button', { name: 'Increase Font Size', exact: true })
    .evaluate(async (grow) => {
      // Dispatch in one task: the explicit size must precede the pending 300 ms step,
      // even on a busy machine. Then let that deadline pass before typing.
      ;(grow as HTMLButtonElement).click()
      ;(grow as HTMLButtonElement).click()
      const input = grow.ownerDocument.querySelector<HTMLInputElement>('input.rb-font-size')!
      input.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '20')
      input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
      await new Promise((resolve) => setTimeout(resolve, 400))
    })
  await page.keyboard.type(' Sized')
  await expect(content).toContainText('Original Home content Sized')
  const typed = content
    .locator('span')
    .filter({ hasText: /Sized$/ })
    .last()
  const fontSize = await typed.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  )
  expect(fontSize).toBeCloseTo((20 * 96) / 72, 2)
})
