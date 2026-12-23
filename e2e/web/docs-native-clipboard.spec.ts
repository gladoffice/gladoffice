// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Editor } from '@tiptap/core'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'
import { clipboardCarriesHtml } from './helpers/clipboard'
import { caretKey } from './helpers/keyboard'

type DocsWindow = Window & { __gladofficeDocs?: { editor: Editor } }

async function selectLine(page: Page, paragraph: Locator) {
  await paragraph.click()
  await page.keyboard.press(caretKey('Home'))
  await page.keyboard.press(caretKey('Shift+End'))
  // the browser's selection, and the editor's own, which follows it a moment later and is what
  // copy and paste act on
  await expect
    .poll(() =>
      paragraph.evaluate((element) => {
        const { state } = (window as DocsWindow).__gladofficeDocs!.editor
        const { from, to } = state.selection
        return [element.ownerDocument.getSelection()?.toString(), state.doc.textBetween(from, to)]
      }),
    )
    .toEqual([await paragraph.innerText(), await paragraph.innerText()])
}

const mac = process.platform === 'darwin'
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/** copies a bold line, pastes it over another with its format, and undoes the paste */
async function pasteFormatted(page: Page) {
  test.slow()
  // Playwright's Linux WebKit keeps only plain text on its clipboard, so a formatted
  // paste cannot be observed there; every engine whose clipboard carries HTML runs it.
  test.skip(
    !(await clipboardCarriesHtml(page)),
    'this browser build drops text/html from its clipboard',
  )
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Native clipboard α字</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Paste target</w:t></w:r></w:p>',
  })
  await dropFile(page, 'Native clipboard.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Paste target')
  await expect(frame.locator('[data-docs-root="svelte"]')).toBeVisible()
  await content.evaluate((element) => {
    element.ownerDocument.addEventListener('copy', (event) => {
      element.setAttribute('data-copied-text', event.clipboardData?.getData('text/plain') ?? '')
    })
    element.ownerDocument.addEventListener('paste', (event) => {
      const records: boolean[] = JSON.parse(element.getAttribute('data-trusted-pastes') ?? '[]')
      records.push(event.isTrusted)
      element.setAttribute('data-trusted-pastes', JSON.stringify(records))
    })
  })
  const source = content.locator('p').nth(0)
  const target = content.locator('p').nth(1)
  await selectLine(page, source)
  await page.keyboard.press('ControlOrMeta+c')
  await expect(content).toHaveAttribute('data-copied-text', 'Native clipboard α字')
  await selectLine(page, target)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(target).toHaveText('Native clipboard α字')
  await expect(target.locator('strong')).toHaveText('Native clipboard α字')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(target).toHaveText('Paste target')
  await expect(source.locator('strong')).toHaveText('Native clipboard α字')
  return { content, target }
}

test('Docs native clipboard shortcuts paste formatted text with undo on macOS', async ({
  page,
}) => {
  test.skip(!mac, 'the next test does this, and pastes plain text too')
  const { content } = await pasteFormatted(page)
  await expect(content).toHaveAttribute('data-trusted-pastes', '[true]')
})

test('Docs native clipboard shortcuts paste formatted and plain text with undo', async ({
  page,
}, info) => {
  // ⇧⌘V pastes formatting there (shortcuts.ts); plain text is ⌥⇧⌘V, the browser's own command
  test.skip(mac, "Playwright's key presses run no Paste and Match Style on macOS")
  const { content, target } = await pasteFormatted(page)
  await selectLine(page, target)
  await page.keyboard.press('Control+Shift+v')
  await expect(target).toHaveText('Native clipboard α字')
  await expect(target.locator('strong')).toHaveCount(0)
  await expect(content).toHaveAttribute('data-trusted-pastes', '[true,true]')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(target).toHaveText('Paste target')
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect(target).toHaveText('Native clipboard α字')
  const saved = await saveDownload(page, info, 'native-clipboard.docx')
  const parsed = await parseDocx(saved.bytes)
  expect(parsed.blocks.map((block) => block.runs?.map((run) => run.text ?? '').join(''))).toEqual([
    'Native clipboard α字',
    'Native clipboard α字',
  ])
  await dropFile(page, 'Reopened clipboard.docx', saved.bytes, mime)
  const reopened = await editor(page, 'docs')
  await expect(reopened.locator('.editor-scroll .tiptap p').nth(1)).toHaveText(
    'Native clipboard α字',
  )
  await expect(reopened.locator('.editor-scroll .tiptap p').nth(1).locator('strong')).toHaveCount(0)
})

test('Docs copy and paste within GladOffice keeps inline equations', async ({ page }, info) => {
  test.skip(
    !(await clipboardCarriesHtml(page)),
    'this browser build drops text/html from its clipboard',
  )
  await fallbackFileApis(page)
  await page.goto('/')
  const bytes = await buildDocx({
    bodyXml:
      '<w:p><w:r><w:t xml:space="preserve">Energy </w:t></w:r>' +
      '<m:oMath><m:r><m:t>E=m</m:t></m:r><m:sSup><m:e><m:r><m:t>c</m:t></m:r></m:e>' +
      '<m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:oMath></w:p>' +
      '<w:p><w:r><w:t>Paste target</w:t></w:r></w:p>',
  })
  await dropFile(page, 'Equation clipboard.docx', Buffer.from(bytes), mime)
  const frame = await editor(page, 'docs')
  const content = frame.locator('.editor-scroll .tiptap').first()
  await expect(content).toContainText('Paste target')
  await expect(content.locator('[data-inline-math] math')).toHaveCount(1)
  await expect(frame.locator('[data-docs-root="svelte"]')).toBeVisible()
  // select the first line; the editor reads the selection on selectionchange, so copy
  // only once it has it (right after opening, a key can land before the editor is ready)
  await expect(async () => {
    await content.locator('p').nth(0).click()
    await page.keyboard.press(caretKey('Home'))
    await page.keyboard.press(caretKey('Shift+End'))
    const selected = await content.evaluate(
      (element) =>
        !(element as HTMLElement & { editor: { state: { selection: { empty: boolean } } } }).editor
          .state.selection.empty,
    )
    expect(selected).toBe(true)
  }).toPass({ timeout: 20_000 })
  await page.keyboard.press('ControlOrMeta+c')
  // the copy has held the equation (math-clipboard.ts) before the caret moves on
  await expect
    .poll(() =>
      content.evaluate((element) =>
        element.ownerDocument.defaultView!.sessionStorage.getItem('gladoffice-math-clipboard'),
      ),
    )
    .not.toBeNull()
  await content.getByText('Paste target', { exact: true }).click()
  await page.keyboard.press(caretKey('End'))
  // paste once the editor's caret is at the end of the target line
  await expect
    .poll(() =>
      content.evaluate((element) => {
        const { state } = (
          element as HTMLElement & {
            editor: { state: { selection: { from: number }; doc: { content: { size: number } } } }
          }
        ).editor
        return state.selection.from === state.doc.content.size - 1
      }),
    )
    .toBe(true)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(content.locator('[data-inline-math] math')).toHaveCount(2)
  const saved = await saveDownload(page, info, 'equation-clipboard.docx')
  const xml = strFromU8(unzipSync(saved.bytes)['word/document.xml']!)
  expect(xml.match(/<m:oMath>/g)).toHaveLength(2)
  expect(xml.match(/<m:sSup>/g)).toHaveLength(2)
})
