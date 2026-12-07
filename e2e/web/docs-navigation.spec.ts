// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

async function openNavigation(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const p = (text: string, props = '') =>
    `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`
  const bytes = await buildDocx({
    bodyXml:
      p('First', '<w:pStyle w:val="Heading1"/>') +
      p('alpha one') +
      p('Child', '<w:pStyle w:val="Heading2"/>') +
      p('alpha child') +
      p('Last', '<w:pStyle w:val="Heading1"/><w:pageBreakBefore/>') +
      '<w:p><w:bookmarkStart w:id="1" w:name="last_anchor"/><w:r><w:t>omega last</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p>',
  })
  await dropFile(
    page,
    'Navigation.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap')
  await expect(content).toContainText('omega last')
  await frame.locator('.ribbon-tabs').getByRole('tab', { name: 'View', exact: true }).click()
  await frame.getByRole('button', { name: 'Navigation Pane', exact: true }).click()
  const pane = frame.locator('.nav-pane')
  await expect(pane).toBeVisible()
  return { frame, content, pane }
}

test('Docs navigation browser menus reorder, select and edit headings with undo', async ({
  page,
}) => {
  const { frame, content, pane } = await openNavigation(page)
  const first = pane.getByRole('treeitem').filter({ hasText: 'First' })
  const child = pane.getByRole('treeitem').filter({ hasText: 'Child' })
  const last = pane.getByRole('treeitem').filter({ hasText: 'Last' })
  await expect(pane.getByRole('treeitem')).toHaveCount(3)
  await first.getByRole('button', { name: 'Collapse', exact: true }).click()
  await expect(pane.getByRole('treeitem')).toHaveCount(2)
  await first.getByRole('button', { name: 'Expand', exact: true }).click()
  await child.click({ button: 'right' })
  await pane.getByRole('menuitem', { name: 'Promote', exact: true }).click()
  await expect(content.locator('h1').filter({ hasText: 'Child' })).toHaveCount(1)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('h2')).toHaveText('Child')
  // Native drag events with one DataTransfer exercise the heading subtree drop path.
  await first.evaluate((source) => {
    const target = [...source.parentElement!.querySelectorAll<HTMLElement>('[role=treeitem]')].find(
      (row) => row.textContent?.includes('Last'),
    )!
    const transfer = new DataTransfer()
    source.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: transfer }))
    const box = target.getBoundingClientRect()
    target.dispatchEvent(
      new DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientY: box.bottom - 1,
      }),
    )
    target.dispatchEvent(
      new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientY: box.bottom - 1,
      }),
    )
  })
  await expect(content.locator('h1').first()).toHaveText('Last')
  await expect(content.locator('h2')).toHaveText('Child')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await first.click({ button: 'right' })
  await pane.getByRole('menuitem', { name: 'Select Heading and Content', exact: true }).click()
  await expect
    .poll(() => content.evaluate((el) => el.ownerDocument.getSelection()?.toString()))
    .toContain('alpha child')
  await last.click({ button: 'right' })
  await pane.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await expect(content).not.toContainText('omega last')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).toContainText('omega last')
})

test('Docs navigation browser pages and results jump to document content', async ({ page }) => {
  const { frame, content, pane } = await openNavigation(page)
  await pane.getByRole('tab', { name: 'Pages', exact: true }).click()
  await expect(pane.locator('.nav-thumb')).toHaveCount(2)
  await pane.locator('.nav-thumb').nth(1).click()
  await expect(pane.locator('.nav-thumb').nth(1)).toHaveAttribute('aria-current', 'page')
  const search = pane.getByRole('searchbox')
  await search.fill('alpha')
  await search.press('Enter')
  await expect(pane.getByRole('option')).toHaveCount(2)
  await pane.getByRole('option').nth(1).click()
  await content.focus()
  await expect
    .poll(() => content.evaluate((el) => el.ownerDocument.getSelection()?.toString()))
    .toBe('alpha')
  await search.press('Escape')
  await expect(pane.getByRole('tab', { name: 'Pages', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(pane.locator('.nav-thumb')).toHaveCount(2)
  await pane.getByRole('button', { name: 'Close', exact: true }).click()
  await frame.getByRole('button', { name: 'Navigation Pane', exact: true }).click()
  await expect(pane.getByRole('tab', { name: 'Pages', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
})

test('Docs find browser shortcuts replace and navigate Go To targets', async ({ page }) => {
  const { frame, content } = await openNavigation(page)
  await content.locator('h1').first().click()
  await page.keyboard.press('ControlOrMeta+f')
  const panel = frame.locator('.find-panel')
  const find = panel.getByRole('textbox', { name: 'Find', exact: true })
  await expect(find).toBeFocused()
  await find.fill('alpha')
  await expect(panel.locator('.find-count')).toHaveText('1/2')
  await find.press('Enter')
  await expect(panel.locator('.find-count')).toHaveText('2/2')
  await page.keyboard.press('Control+h')
  const replacement = panel.getByRole('textbox', { name: 'Replace with', exact: true })
  await expect(replacement).toBeFocused()
  await replacement.fill('beta')
  await panel.getByRole('button', { name: 'Replace All', exact: true }).click()
  await expect(content).toContainText('beta child')
  await replacement.press('Escape')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await content.locator('h1').first().click()
  const mac = await page.evaluate(() => /Mac/.test(navigator.platform))
  await page.keyboard.press(mac ? 'Meta+Alt+g' : 'Control+g')
  await expect(panel.getByRole('tab', { name: 'Go To', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  const what = panel.getByRole('combobox', { name: 'Go to what', exact: true })
  await what.click()
  await panel.locator('[role="option"][data-value="heading"]').click()
  const number = panel.getByRole('textbox', { name: 'Number, or +N / -N', exact: true })
  await number.fill('3')
  await number.press('Enter')
  await content.focus()
  await expect
    .poll(() =>
      content.evaluate(
        (el) =>
          el.ownerDocument.getSelection()?.anchorNode?.parentElement?.closest('h1')?.textContent,
      ),
    )
    .toBe('Last')
  await what.click()
  await panel.locator('[role="option"][data-value="bookmark"]').click()
  const bookmark = panel.getByRole('combobox', { name: 'Bookmark', exact: true })
  await expect(bookmark).toBeFocused()
  await bookmark.click()
  await panel.locator('[role="option"][data-value="last_anchor"]').click()
  await bookmark.press('Enter')
  await content.focus()
  await expect
    .poll(() =>
      content.evaluate(
        (el) =>
          el.ownerDocument.getSelection()?.anchorNode?.parentElement?.closest('p')?.textContent,
      ),
    )
    .toBe('omega last')
  await bookmark.focus()
  await bookmark.press('Escape')
  await expect(panel).toHaveCount(0)
})
