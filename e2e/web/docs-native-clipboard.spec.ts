// SPDX-License-Identifier: Apache-2.0
import { expect, test, type Locator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis, saveDownload } from './helpers'

async function selectLine(page: Page, paragraph: Locator) {
  await paragraph.click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await expect
    .poll(() => paragraph.evaluate((element) => element.ownerDocument.getSelection()?.toString()))
    .toBe(await paragraph.innerText())
}

/** Whether this browser build's own clipboard carries HTML from a copy to a paste. */
async function clipboardCarriesHtml(page: Page) {
  const probe = await page.context().newPage()
  try {
    await probe.route('http://clipboard-probe.test/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div contenteditable="true"><p id="a">Probe</p><p id="b">x</p></div>',
      }),
    )
    await probe.goto('http://clipboard-probe.test/')
    await probe.evaluate(() => {
      document.addEventListener('copy', (event) => {
        event.preventDefault()
        event.clipboardData?.setData('text/html', '<b>Probe</b>')
        event.clipboardData?.setData('text/plain', 'Probe')
      })
      document.addEventListener('paste', (event) => {
        event.preventDefault()
        document.body.dataset.html = event.clipboardData?.getData('text/html') ?? ''
      })
    })
    await probe.locator('#a').click()
    await probe.keyboard.press('ControlOrMeta+c')
    await probe.locator('#b').click()
    await probe.keyboard.press('ControlOrMeta+v')
    await expect(probe.locator('body')).toHaveAttribute('data-html')
    return (await probe.locator('body').getAttribute('data-html'))!.includes('<b>')
  } finally {
    await probe.close()
  }
}

test('Docs native clipboard shortcuts paste formatted and plain text with undo', async ({
  page,
}, info) => {
  // Playwright's Linux WebKit keeps only plain text on its clipboard, so a formatted
  // paste cannot be observed there; every engine whose clipboard carries HTML runs it.
  test.skip(
    !(await clipboardCarriesHtml(page)),
    'this browser build drops text/html from its clipboard',
  )
  await fallbackFileApis(page)
  await page.goto('/')
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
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
  await selectLine(page, target)
  await page.keyboard.press('ControlOrMeta+Shift+v')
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
  const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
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
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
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
  await page.keyboard.press('End')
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
