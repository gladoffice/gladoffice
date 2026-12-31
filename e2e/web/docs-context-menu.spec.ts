// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'

async function openDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:fldSimple w:instr="PAGE"><w:r><w:t>3</w:t></w:r></w:fldSimple></w:p>' +
      '<w:p><w:bookmarkStart w:id="1" w:name="Here"/><w:r><w:t>Link target</w:t></w:r><w:bookmarkEnd w:id="1"/></w:p>' +
      '<w:p><w:hyperlink w:anchor="Here"><w:r><w:t>Go to target</w:t></w:r></w:hyperlink></w:p>' +
      '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>' +
      ['A', 'B']
        .map(
          (row) =>
            '<w:tr>' +
            [1, 2]
              .map((column) => `<w:tc><w:p><w:r><w:t>${row}${column}</w:t></w:r></w:p></w:tc>`)
              .join('') +
            '</w:tr>',
        )
        .join('') +
      '</w:tbl><w:p/>',
  })
  await dropFile(
    page,
    'Context menu.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Link target')
  return { frame, content }
}

test('Docs context menu table actions preserve selection and undo', async ({ page }) => {
  const { frame, content } = await openDocument(page)
  const table = content.locator('table')
  await table.getByText('A1', { exact: true }).click({ button: 'right' })
  const menu = frame.locator('.ctx-menu')
  const insert = menu.getByRole('menuitem', { name: 'Insert', exact: true })
  await insert.focus()
  await insert.press('ArrowRight')
  await expect(menu.getByRole('menuitem', { name: 'Insert Above', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(table.locator('tr')).toHaveCount(3)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('tr')).toHaveCount(2)
  await table.getByText('A1', { exact: true }).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Cell Alignment', exact: true }).click()
  await menu.getByRole('menuitem', { name: 'Align Bottom Right', exact: true }).click()
  await expect(table.locator('td').first()).toHaveCSS('vertical-align', 'bottom')
  await expect(table.locator('td').first().locator('p')).toHaveCSS('text-align', 'right')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(table.locator('td').first().locator('p')).not.toHaveCSS('text-align', 'right')
})

test('Docs context menu keyboard routes field editing and safe links', async ({ page }) => {
  const { frame, content } = await openDocument(page)
  await content.locator('[data-instr-field]').click({ button: 'right' })
  const menu = frame.locator('.ctx-menu')
  const field = menu.getByRole('menuitem', { name: 'Edit Field…', exact: true })
  await field.focus()
  await field.press('Enter')
  const dialog = frame.getByRole('dialog', { name: 'Field', exact: true })
  await expect(dialog.getByRole('textbox', { name: 'Field code', exact: true })).toHaveValue('PAGE')
  await dialog.getByRole('textbox').press('Escape')
  await expect(content).toBeFocused()
  await content.getByText('Go to target', { exact: true }).click({ button: 'right' })
  const open = menu.getByRole('menuitem', { name: 'Open Hyperlink', exact: true })
  await expect(open).toBeEnabled()
  await open.focus()
  await open.press('Enter')
  await expect(menu).toHaveCount(0)
  await expect(content.getByText('Link target', { exact: true })).toBeVisible()
  await content.getByText('Go to target', { exact: true }).click({ button: 'right' })
  await menu.getByRole('menuitem', { name: 'Remove Hyperlink', exact: true }).click()
  await expect(content.locator('a[href="#Here"]')).toHaveCount(0)
  await expect(content).toContainText('Go to target')
})

test('Docs context menu opened with the mouse shows no focus ring until an arrow key', async ({
  page,
}) => {
  const { frame, content } = await openDocument(page)
  const menu = frame.locator('.ctx-menu')
  const ringed = menu.locator('.ctx-item:focus-visible')
  const target = content.getByText('Link target', { exact: true })
  await target.click({ button: 'right' })
  await expect(menu).toBeFocused()
  await expect(ringed).toHaveCount(0)
  await expect(menu).toHaveCSS('outline-style', 'none')
  await page.keyboard.press('ArrowDown')
  await expect(ringed).toHaveCount(1)
})

test('Docs context menu shows the focus ring only when opened from the keyboard, inside the item', async ({
  page,
  browserName,
}) => {
  // the editor opens on the browser's own contextmenu event, which Playwright's Firefox and
  // WebKit never make from Shift+F10 (docs/testing/e2e.md)
  test.skip(browserName !== 'chromium', 'no contextmenu event from Shift+F10 under Playwright')
  test.skip(process.platform === 'darwin', 'Shift+F10 opens no menu on a Mac')
  const { frame, content } = await openDocument(page)
  const menu = frame.locator('.ctx-menu')
  const ringed = menu.locator('.ctx-item:focus-visible')
  await content.getByText('Link target', { exact: true }).click()
  await page.keyboard.press('Shift+F10')
  const first = await menu.locator('.ctx-item:not(:disabled)').first().getAttribute('data-menu-id')
  await expect(ringed).toHaveAttribute('data-menu-id', first ?? '')
  // drawn inside the item, so the menu's scroll box cannot clip it
  await expect(ringed).toHaveCSS('outline-style', 'solid')
  await expect(ringed).toHaveCSS('outline-offset', '-2px')
  const [item, box] = await Promise.all([ringed.boundingBox(), menu.boundingBox()])
  expect(item!.x).toBeGreaterThanOrEqual(box!.x)
  expect(item!.x + item!.width).toBeLessThanOrEqual(box!.x + box!.width)
})
