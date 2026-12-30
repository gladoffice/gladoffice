// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function openDocument(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Format target</w:t></w:r></w:p>' })
  await dropFile(
    page,
    'Format dialogs.docx',
    Buffer.from(bytes),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toHaveText('Format target')
  await settled(frame, content)
  await content.click()
  await content.press('ControlOrMeta+a')
  return { frame, content }
}
/**
 * The opened file's pagination has settled: one page counted, the fallback faces of its missing
 * fonts loaded (the reflow they start remeasures the pages) and the page's height the same
 * on two reads. A late pass could otherwise move the selection the test makes.
 */
async function settled(frame: FrameLocator, content: Locator) {
  await expect(frame.locator('.status-page')).toHaveText('Page 1 of 1')
  await content.evaluate(() => document.fonts.ready.then(() => undefined))
  let last = ''
  await expect
    .poll(
      async () => {
        const now = await content.evaluate(
          (el) =>
            `${el.closest('.editor-scroll')?.scrollHeight}/${el.getBoundingClientRect().height}`,
        )
        const same = now === last
        last = now
        return same
      },
      { message: 'the pages still change', intervals: [300] },
    )
    .toBe(true)
}
async function pick(dialog: Locator, label: string, value: string) {
  await dialog.getByRole('combobox', { name: label, exact: true }).click()
  await dialog.locator(`.gs-dd-item[data-value="${value}"]`).click()
}

test('Docs Font dialog applies both tabs and saves character formatting', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openDocument(page)
  await content.press('ControlOrMeta+d')
  const dialog = frame.getByRole('dialog', { name: 'Font', exact: true })
  await expect(dialog).toBeVisible()
  const style = dialog.getByRole('combobox', { name: 'Font style', exact: true })
  await style.click()
  await style.press('Escape')
  await expect(dialog).toBeVisible()
  await style.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(content).toBeFocused()
  await content.press('ControlOrMeta+d')
  await pick(dialog, 'Font style', 'boldItalic')
  await pick(dialog, 'Size', '14')
  await dialog.getByRole('checkbox', { name: 'Small caps', exact: true }).check()
  await dialog.getByRole('tab', { name: 'Advanced', exact: true }).click()
  // the Scale field has a list of presets (a datalist), so it is a combobox
  await dialog.getByRole('combobox', { name: 'Scale', exact: true }).fill('150')
  await pick(dialog, 'Spacing', 'expanded')
  await dialog.getByRole('textbox', { name: 'By', exact: true }).first().fill('2')
  await pick(dialog, 'Position', 'raised')
  await dialog.getByRole('textbox', { name: 'By', exact: true }).nth(1).fill('3')
  await expect(dialog.locator('.font-preview span')).toHaveCSS('vertical-align', '4px')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content.locator('strong em, em strong')).toContainText('Format target')
  const saved = await saveDownload(page, testInfo, 'font-dialog.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].runs?.[0]).toMatchObject({
    bold: true,
    italic: true,
    sizeHalfPoints: 28,
    caps: 'small',
    charScalePct: 150,
    charSpacingTwips: 40,
    positionHalfPoints: 6,
  })
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('strong, em')).toHaveCount(0)
})

test('a pagination pass while the Font dialog is open keeps the selection it applies to', async ({
  page,
}) => {
  const { frame, content } = await openDocument(page)
  type Sel = { from: number; to: number }
  const selection = () =>
    content.evaluate((element) => {
      const win = element.ownerDocument.defaultView as Window & {
        __gladofficeDocs?: { editor: { state: { selection: Sel } } }
      }
      const { from, to } = win.__gladofficeDocs!.editor.state.selection
      return { from, to }
    })
  const selected = await selection()
  expect(selected.to - selected.from).toBeGreaterThan(10)
  await content.press('ControlOrMeta+d')
  const dialog = frame.getByRole('dialog', { name: 'Font', exact: true })
  await expect(dialog).toBeVisible()
  // a redraw while the dialog holds focus leaves the page selection collapsed in the text,
  // and a pagination pass runs late (a font finished loading)
  await content.evaluate((element) => {
    const text = element.querySelector('p')!.firstChild!
    element.ownerDocument.getSelection()!.collapse(text, 3)
    element.ownerDocument.fonts.dispatchEvent(new Event('loadingdone'))
  })
  await page.waitForTimeout(1200)
  expect(await selection()).toEqual(selected)
  await dialog.getByRole('combobox', { name: 'Font style', exact: true }).press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(content).toBeFocused()
  // a page read right after focus returns (a DOM write inside the editor) keeps it too
  await content.evaluate((element) => element.querySelector('p')!.setAttribute('data-probe', '1'))
  await page.waitForTimeout(100)
  // (a page read may turn Ctrl+A's whole-document selection into the same text range)
  const after = await selection()
  expect(after.to - after.from).toBeGreaterThanOrEqual('Format target'.length)
  await content.press('ControlOrMeta+d')
  await pick(dialog, 'Font style', 'bold')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content.locator('strong')).toHaveText('Format target')
})

test('Docs Paragraph dialog takes an indent in characters and spacing in lines', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openDocument(page)
  await content.press('ControlOrMeta+Alt+m')
  const dialog = frame.getByRole('dialog', { name: 'Paragraph', exact: true })
  await expect(dialog).toBeVisible()
  const left = dialog.getByRole('textbox', { name: 'Left indent', exact: true })
  await left.fill('2ch')
  await left.press('Tab')
  await expect(left).toHaveValue('2')
  const before = dialog.getByRole('textbox', { name: 'Space before', exact: true })
  await before.fill('1 line')
  await before.press('Tab')
  await expect(before).toHaveValue('1')
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  const saved = await saveDownload(page, testInfo, 'paragraph-units.docx')
  const zip = await JSZip.loadAsync(saved.bytes)
  const xml = await zip.file('word/document.xml')!.async('string')
  expect(xml).toMatch(/<w:ind [^>]*w:leftChars="200"/)
  expect(xml).toMatch(/<w:spacing [^>]*w:beforeLines="100"/)
})

test('Docs Paragraph dialog applies both tabs and restores them with one undo', async ({
  page,
}, testInfo) => {
  const { frame, content } = await openDocument(page)
  await content.press('ControlOrMeta+Alt+m')
  const dialog = frame.getByRole('dialog', { name: 'Paragraph', exact: true })
  await expect(dialog).toBeVisible()
  await pick(dialog, 'Alignment', 'center')
  await pick(dialog, 'Line spacing', 'exact')
  await dialog.getByRole('textbox', { name: /^At/ }).fill('18.5')
  await dialog.getByRole('textbox', { name: 'Left indent', exact: true }).fill('-0.25 in')
  await pick(dialog, 'Special', 'hanging')
  await dialog.getByRole('textbox', { name: 'By', exact: true }).fill('0.5 in')
  await pick(dialog, 'Outline level', '3')
  await dialog.getByRole('tab', { name: 'Line and Page Breaks', exact: true }).click()
  await dialog.getByRole('checkbox', { name: 'Keep with next', exact: true }).check()
  await dialog.getByRole('checkbox', { name: 'Keep lines together', exact: true }).check()
  await dialog.getByRole('button', { name: 'OK', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(content.locator('h3')).toHaveCSS('text-align', 'center')
  await frame.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(content.locator('h3')).toHaveCount(0)
  const undone = await saveDownload(page, testInfo, 'paragraph-dialog-undo.docx')
  const restored = await parseDocx(undone.bytes)
  expect(restored.blocks[0].type).toBe('paragraph')
  expect(restored.blocks[0].runs?.map((run) => run.text).join('')).toBe('Format target')
  expect(restored.blocks[0].format?.align ?? 'left').toBe('left')
  expect(restored.blocks[0].format?.indentLeft ?? 0).toBe(0)
  expect(restored.blocks[0].format?.indentFirstLine ?? 0).toBe(0)
  expect(restored.blocks[0].format?.lineRawTwips ?? 0).toBe(0)
  expect(restored.blocks[0].format?.keepNext ?? false).toBe(false)
  expect(restored.blocks[0].format?.keepLines ?? false).toBe(false)
  await frame.getByRole('button', { name: 'Redo', exact: true }).click()
  const saved = await saveDownload(page, testInfo, 'paragraph-dialog.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks[0].format).toMatchObject({
    align: 'center',
    lineRule: 'exact',
    lineRawTwips: 370,
    indentLeft: -360,
    indentFirstLine: -720,
    keepNext: true,
    keepLines: true,
  })
  expect(parsed.blocks[0]).toMatchObject({ type: 'heading', level: 3, outlineOnly: true })
})
