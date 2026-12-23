// SPDX-License-Identifier: Apache-2.0
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { hashProtectionPassword, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx, IMAGE_PARAGRAPH_XML } from '../../packages/docx-engine/tests/helpers/build-docx'
import { allowClipboard, clipboardTestOptions, dropFile, editor } from './helpers'
import { clickRibbonButton, openRibbonTab, revealRibbonControl } from './docs-ribbon-helpers'
import {
  clickReachable,
  expectChromeRegion,
  expectReachable,
  startMobile,
} from './mobile-reachability-helpers'
import { dismissPhoneDialog, inspectPhoneDialog } from './narrow-dialog-helpers'
import { independentlyReadPdfText } from './pdf-helpers'

test.use({
  ...clipboardTestOptions,
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  // reachability is checked by state (expectReachable); a click on a slow CPU may take longer
  actionTimeout: 30_000,
})

async function openDocs(page: Page) {
  await startMobile(page, 'en')
  await dropFile(
    page,
    'Phone.docx',
    Buffer.from(
      await buildDocx({
        bodyXml:
          '<w:p><w:r><w:t>Phone first page</w:t></w:r></w:p>' +
          '<w:p><w:pPr><w:pageBreakBefore/></w:pPr><w:r><w:t>Phone second page</w:t></w:r></w:p>',
      }),
    ),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Phone first page')
  await content.getByText('Phone first page', { exact: true }).click()
  return { frame, content }
}

async function tab(frame: FrameLocator, name: string) {
  const control = frame.locator('.ribbon-tabs').getByRole('tab', { name, exact: true })
  if ((await control.getAttribute('aria-selected')) === 'true') return
  await expectReachable(control)
  await openRibbonTab(frame, (await control.getAttribute('data-ribbon-tab'))!)
}

async function fileItem(frame: FrameLocator, name: string | RegExp) {
  await clickReachable(frame.locator('.gladoffice-file-menu-trigger'))
  await clickReachable(frame.getByRole('menuitem', { name, exact: typeof name === 'string' }))
}

test('Docs phone chart data stays editable as categories grow', async ({ page }) => {
  const { frame, content } = await openDocs(page)
  await tab(frame, 'Insert')
  await clickRibbonButton(frame, 'Chart')
  const dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('textbox', { name: 'Chart Title', exact: true }).fill('Phone chart')
  for (let i = 0; i < 4; i++)
    await clickReachable(dialog.getByRole('button', { name: '+ Category', exact: true }))
  await expectChromeRegion(dialog)
  const category = dialog.getByRole('textbox', { name: 'Category 7', exact: true })
  await expectReachable(category)
  await category.fill('Last category')
  const value = dialog.getByRole('textbox', { name: 'Series 1: Last category', exact: true })
  await expectReachable(value)
  await value.fill('42')
  await clickReachable(dialog.getByRole('button', { name: 'Insert', exact: true }))
  await expect(dialog).toBeHidden()
  await expect(content.locator('.doc-chart-title')).toHaveText('Phone chart')
  await expect(content.locator('.doc-chart')).toContainText('Last category')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('.doc-chart')).toHaveCount(0)
})

test('Docs phone print keeps preview navigation and page ranges usable', async ({ page }) => {
  const { frame, content } = await openDocs(page)
  await fileItem(frame, /^Print/)
  const dialog = frame.getByRole('dialog', { name: 'Print', exact: true })
  await expect(dialog.locator('.print-preview-nav')).toContainText('1 / 2')
  await inspectPhoneDialog(dialog)
  const preview = dialog.locator('.print-preview-page')
  await expectChromeRegion(preview)
  expect((await preview.boundingBox())!.width).toBeGreaterThan(150)
  expect((await preview.boundingBox())!.height).toBeGreaterThan(100)
  await clickReachable(dialog.getByRole('button', { name: 'Next page', exact: true }))
  await expect(dialog.locator('.print-preview-nav')).toContainText('2 / 2')
  await dialog.getByRole('radio', { name: 'Custom range', exact: true }).check()
  const range = dialog.getByPlaceholder('e.g. 1,3,5-8')
  await range.fill('3')
  await expect(dialog.getByRole('button', { name: 'Print', exact: true })).toBeDisabled()
  await range.fill('2')
  await expect(dialog.getByRole('button', { name: 'Print', exact: true })).toBeEnabled()
  await dismissPhoneDialog(dialog)
  await expect(content).toContainText('Phone second page')
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs phone insertion dialogs apply tables links bookmarks and equations', async ({
  page,
}) => {
  const { frame, content } = await openDocs(page)
  await tab(frame, 'Insert')
  await clickRibbonButton(frame, 'Table')
  await frame.getByRole('button', { name: 'Insert Table…', exact: true }).click()
  let dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('spinbutton', { name: 'Number of columns', exact: true }).fill('2')
  await dialog.getByRole('spinbutton', { name: 'Number of rows', exact: true }).fill('3')
  await dismissPhoneDialog(dialog, 'OK')
  await expect(content.locator('table tr')).toHaveCount(3)
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await content.getByText('Phone first page', { exact: true }).click()
  await tab(frame, 'Insert')
  await clickRibbonButton(frame, 'Bookmark')
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('textbox').fill('PhoneBookmark')
  await clickReachable(dialog.getByRole('button', { name: 'Add', exact: true }))
  await expect(dialog.locator('.bookmark-name')).toHaveText('PhoneBookmark')
  await dismissPhoneDialog(dialog, 'Close')
  await clickRibbonButton(frame, 'Cross-reference')
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await clickReachable(dialog.getByRole('button', { name: 'PhoneBookmark', exact: true }))
  await expect(content.locator('.doc-ref-field')).toHaveCount(1)
  await content.press('ControlOrMeta+k')
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('textbox').nth(0).fill('Phone link')
  await dialog.getByRole('textbox').nth(1).fill('https://example.com/')
  await dismissPhoneDialog(dialog, 'Insert')
  await expect(content.getByRole('link', { name: 'Phone link' })).toHaveAttribute(
    'href',
    'https://example.com/',
  )
  await tab(frame, 'Insert')
  await clickRibbonButton(frame, 'Equation')
  await frame.getByRole('button', { name: 'π Insert New Equation (LaTeX)…', exact: true }).click()
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('textbox', { name: 'LaTeX', exact: true }).fill('x^2')
  await expect(dialog.locator('math')).toBeVisible()
  await dismissPhoneDialog(dialog, 'Insert')
  await expect(content.locator('math')).toBeVisible()
})

test('Docs phone page and reference dialogs cancel without editing', async ({ page }) => {
  const { frame } = await openDocs(page)
  for (const [ribbon, commands, title] of [
    ['Layout', ['Margins', 'Custom Margins…'], 'Custom Page Margins'],
    ['Layout', ['Size', 'More Paper Sizes…'], 'Paper Size'],
    ['Insert', ['Page Number', 'Format Page Numbers…'], 'Page Number Format'],
    ['References', ['Caption'], 'Caption'],
    ['References', ['Insert Citation', 'Add New Source…'], 'Create Source'],
    ['References', ['Index', 'Mark Entry (XE)'], 'Mark Index Entry'],
    ['Design', ['Watermark', 'Custom Text Watermark…'], 'Custom Text Watermark'],
  ] as const) {
    await test.step(title, async () => {
      await tab(frame, ribbon)
      for (const name of commands) await clickRibbonButton(frame, name)
      const dialog = frame.getByRole('dialog')
      await inspectPhoneDialog(dialog)
      await dismissPhoneDialog(dialog)
      await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
    })
  }
})

test('Docs phone table dialogs keep every tab and action reachable', async ({ page }) => {
  const { frame, content } = await openDocs(page)
  await tab(frame, 'Insert')
  await clickRibbonButton(frame, 'Table')
  await frame.getByRole('button', { name: 'Insert Table…', exact: true }).click()
  await frame.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click()
  const table = content.locator('table').first()
  for (const commands of [
    ['Table Properties'],
    ['Cell Margins'],
    ['Split Cells'],
    ['Insert Cells…'],
    ['Delete', 'Delete Cells…'],
  ]) {
    await table.locator('td').first().click()
    await tab(frame, 'Table Layout')
    for (const name of commands) await clickRibbonButton(frame, name)
    const dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    await dismissPhoneDialog(dialog)
    await expect(table.locator('tr')).toHaveCount(2)
    await expect(table.locator('td')).toHaveCount(10)
  }
})

test('Docs phone formatting and preferences retain usable controls', async ({ page }) => {
  const { frame, content } = await openDocs(page)
  const paragraphs = content.locator(':scope > p')
  const markup = () => paragraphs.evaluateAll((nodes) => nodes.map((node) => node.outerHTML))
  // paginated first: the page break marks the paragraph after it
  await expect(content.locator('.page-gap:not(.page-gap-carry)')).toHaveCount(1)
  const original = await markup()
  for (const key of [
    'ControlOrMeta+d',
    'ControlOrMeta+Alt+m',
    'ControlOrMeta+k',
    'ControlOrMeta+/',
  ]) {
    await content.getByText('Phone first page', { exact: true }).click()
    await page.keyboard.press(key)
    const dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    await dialog.press('Escape')
    await expect(dialog).toBeHidden()
    await expect.poll(markup).toEqual(original)
    await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
  }
  await fileItem(frame, 'Preferences')
  let dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('combobox').click()
  await dialog.locator('[role="option"][data-value="cm"]').click()
  await dismissPhoneDialog(dialog, 'Close')
  await fileItem(frame, 'Preferences')
  await expect(frame.getByRole('dialog').getByRole('combobox')).toHaveAttribute('value', 'cm')
  await dismissPhoneDialog(frame.getByRole('dialog'), 'Close')
  await tab(frame, 'Home')
  const paste = frame.getByTestId('ribbon-paste-menu')
  await revealRibbonControl(frame, paste)
  await paste.click()
  await frame.getByRole('menuitem', { name: 'Set Default Paste…', exact: true }).click()
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog, 'Close')
  await tab(frame, 'View')
  const zoom = frame
    .getByRole('button', { name: 'Zoom', exact: true, includeHidden: true })
    .and(frame.locator(':not([data-ribbon-fold])'))
  await revealRibbonControl(frame, zoom)
  await clickReachable(zoom)
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog)
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs phone exports produce a readable PDF', async ({ page }, info) => {
  const { frame } = await openDocs(page)
  const next = page.waitForEvent('download', { timeout: 60_000 })
  await fileItem(frame, /^Export PDF/)
  const download = await next
  const path = info.outputPath('phone.pdf')
  await download.saveAs(path)
  const text = await independentlyReadPdfText(await readFile(path))
  expect(text).toContain('Phone first page')
  expect(text).toContain('Phone second page')
})

test('Docs phone numbering value applies and undoes a list restart', async ({ page }) => {
  const { frame, content } = await openDocs(page)
  const numbering = frame.locator(
    '[data-paragraph-group] button[aria-label="Numbering"][aria-pressed]',
  )
  await revealRibbonControl(frame, numbering)
  await clickReachable(numbering)
  const target = content.locator('[data-num]').first()
  await expect(target).toBeVisible()
  await target.click({ button: 'right' })
  await clickReachable(frame.getByRole('menuitem', { name: 'Set Numbering Value…', exact: true }))
  const dialog = frame.getByRole('dialog', { name: 'Set Numbering Value', exact: true })
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('spinbutton', { name: 'Set value to', exact: true }).fill('7')
  await expect(dialog.locator('.list-dialog-preview-line')).toContainText('7')
  await dismissPhoneDialog(dialog, 'OK')
  await expect(target).toHaveAttribute('data-marker', '7.')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(target).toHaveAttribute('data-marker', '1.')
})

test('Docs phone picture dialogs preserve images on cancellation', async ({ page }) => {
  await startMobile(page, 'en')
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 120
    canvas.height = 80
    const context = canvas.getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, 120, 80)
    context.fillStyle = 'red'
    context.fillRect(30, 20, 60, 40)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  await dropFile(
    page,
    'Phone picture.docx',
    Buffer.from(
      await buildDocx({
        bodyXml: IMAGE_PARAGRAPH_XML + '<w:p/>',
        extraRels:
          '<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>',
        binaryParts: [
          { path: 'word/media/image1.png', base64, extension: 'png', contentType: 'image/png' },
        ],
      }),
    ),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const image = frame.locator('.editor-scroll .tiptap .doc-img-wrap img').first()
  await expect(image).toBeVisible()
  const original = await image.getAttribute('src')
  // the shared Remove background dialog names itself (docs/spec/editors.md, Remove Background)
  for (const [name, title] of [
    ['Crop', 'Crop'],
    ['Remove Background', 'Remove background'],
  ]) {
    await image.click()
    await clickRibbonButton(frame, name)
    const dialog = frame.getByRole('dialog', { name: title, exact: true })
    await inspectPhoneDialog(dialog)
    if (name === 'Remove Background') {
      await clickReachable(dialog.getByRole('radio', { name: 'By color', exact: true }))
      await dialog.getByRole('slider').fill('50')
    }
    await dismissPhoneDialog(dialog)
    await expect(image).toHaveAttribute('src', original!)
  }
  await image.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'View Image', exact: true }).click()
  const viewer = frame.getByTestId('docs-image-viewer')
  await inspectPhoneDialog(viewer)
  await clickReachable(viewer.getByRole('button', { name: 'Zoom In', exact: true }))
  await expect(viewer.locator('.gs-imgview-zoom')).toHaveText('125%')
  await clickReachable(viewer.locator('[data-imgview-close]'))
  await expect(viewer).toBeHidden()
  await expect(page.locator('.tab.is-dirty')).toHaveCount(0)
})

test('Docs phone field note and protection prompts keep their actions reachable', async ({
  page,
}) => {
  const { frame, content } = await openDocs(page)
  await tab(frame, 'Review')
  await clickRibbonButton(frame, 'Protect Document')
  let dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog
    .getByRole('checkbox', { name: 'Restrict editing', exact: true })
    .locator('..')
    .click()
  await inspectPhoneDialog(dialog)
  await dismissPhoneDialog(dialog)
  await clickReachable(frame.locator('.status-wordcount'))
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await expect(
    dialog
      .getByRole('row')
      .filter({ hasText: /^Pages/ })
      .getByRole('cell')
      .last(),
  ).toHaveText('2')
  await dismissPhoneDialog(dialog, 'Close')
  await tab(frame, 'References')
  for (const name of ['Insert Footnote', 'Insert Endnote']) {
    await clickRibbonButton(frame, name)
    dialog = frame.getByRole('dialog')
    await inspectPhoneDialog(dialog)
    await dialog.getByRole('textbox').fill('Unapplied note')
    await dismissPhoneDialog(dialog)
  }
  await tab(frame, 'Insert')
  await clickRibbonButton(frame, 'Field')
  await clickRibbonButton(frame, 'Page number (current page)')
  const field = content.locator('[data-instr-field]').first()
  await field.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit Field…', exact: true }).click()
  dialog = frame.getByRole('dialog')
  await inspectPhoneDialog(dialog)
  await dialog.getByRole('textbox', { name: 'Field code', exact: true }).fill('FILENAME')
  await dismissPhoneDialog(dialog, 'OK')
  await expect(field).toHaveText('Phone.docx')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(field).toHaveAttribute('data-instr-field', 'PAGE')
})

test('Docs phone password prompt rejects a wrong password and unlocks editing', async ({
  page,
}) => {
  await startMobile(page, 'en')
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Password phone</w:t></w:r></w:p>' }),
  )
  const bytes = await saveDocx(
    parsed,
    parsed.blocks
      .filter((block) => !block.hidden && block.docxIndex !== null)
      .map((block) => ({ kind: 'original' as const, docxIndex: block.docxIndex! })),
    {
      writeProtection: await hashProtectionPassword('phone-password', 1000),
    },
  )
  await dropFile(
    page,
    'Password phone.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const dialog = frame.getByRole('dialog', { name: 'Write-Protected', exact: true })
  await inspectPhoneDialog(dialog)
  await dialog.locator('input').fill('wrong')
  await clickReachable(dialog.getByRole('button', { name: 'OK', exact: true }))
  await expect(dialog.getByRole('alert')).toContainText('The password is incorrect')
  await inspectPhoneDialog(dialog)
  await dialog.locator('input').fill('phone-password')
  await dismissPhoneDialog(dialog, 'OK')
  await expect(frame.locator('.editor-scroll .tiptap').first()).toHaveAttribute(
    'contenteditable',
    'true',
  )
})

test('Docs phone Paste Special applies real clipboard text and undoes it', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  const { frame, content } = await openDocs(page)
  await content.press('ControlOrMeta+End')
  await frame.locator('body').evaluate(() => navigator.clipboard.writeText('Phone clipboard text'))
  const paste = frame.getByTestId('ribbon-paste-menu')
  await revealRibbonControl(frame, paste)
  await clickReachable(paste)
  await frame.getByRole('menuitem', { name: 'Paste Special', exact: false }).click()
  const dialog = frame.getByRole('dialog', { name: 'Paste Special', exact: true })
  await inspectPhoneDialog(dialog)
  const keyboardPaste = dialog.getByRole('textbox', { name: 'Paste', exact: true })
  if (await keyboardPaste.isVisible()) await keyboardPaste.press('ControlOrMeta+v')
  await dismissPhoneDialog(dialog, 'OK')
  await expect(content).toContainText('Phone clipboard text')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content).not.toContainText('Phone clipboard text')
  await expect(content).toContainText('Phone second page')
})
