// SPDX-License-Identifier: Apache-2.0
// Keys that wait with the click before them (docs/spec/docs-browser-entry.md).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { buildDocx } from '../../packages/docx-engine/tests/helpers/build-docx'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { caretKey } from './helpers/keyboard'

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`

test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'the others lose input, or hang, in a synchronous request',
)

/** the document opened, the caret at the end of its first paragraph */
async function open(page: Page, bodyXml: string) {
  await fallbackFileApis(page)
  await page.goto('/')
  // no default font, so no missing-font notice arrives late and resizes the editor at a click
  const extraStylesXml = '<w:docDefaults><w:rPrDefault><w:rPr/></w:rPrDefault></w:docDefaults>'
  const bytes = Buffer.from(await buildDocx({ bodyXml, extraStylesXml }))
  await dropFile(page, 'Busy.docx', bytes, DOCX)
  const frame = await editor(page, 'docs')
  const paragraphs = frame.locator('.editor-scroll .tiptap p')
  await paragraphs.nth(0).click()
  // on a Mac, End scrolls the click's paragraph out of the window
  await page.keyboard.press(caretKey('End'))
  return { frame, paragraphs }
}

/** a click in the paragraph, then the keys, while the page waits for a synchronous request: they
 *  queue up behind it */
async function clickAndPressWhileBusy(page: Page, paragraph: Locator, keys: string[]) {
  const { x, y, width, height } = (await paragraph.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  let answer = () => Promise.resolve()
  const held = new Promise<void>((resolve) => {
    void page.route('**/held', (route) => {
      answer = () => route.fulfill({ body: '' })
      resolve()
    })
  })
  await paragraph.evaluate(() => {
    setTimeout(() => {
      const request = new XMLHttpRequest()
      request.open('GET', '/held', false)
      request.send()
    })
  })
  await held
  const input = [page.mouse.down(), page.mouse.up(), ...keys.map((key) => page.keyboard.press(key))]
  await answer()
  await Promise.all(input)
}

test('Docs keys pressed after a click on a busy page edit where the click was', async ({
  page,
}) => {
  const { paragraphs } = await open(page, p('First') + p('Second'))
  await page.keyboard.type('!')
  await expect(paragraphs.nth(0)).toHaveText('First!')
  await clickAndPressWhileBusy(page, paragraphs.nth(1), ['Enter', 'x'])
  await expect(paragraphs).toHaveText(['First!', 'Second', 'x'])
})

test('Docs menu key pressed after a click on a busy page opens the menu of the click', async ({
  page,
}) => {
  test.skip(process.platform === 'darwin', 'Shift+F10 opens no menu on a Mac')
  const field = '<w:p><w:fldSimple w:instr="PAGE"><w:r><w:t>3</w:t></w:r></w:fldSimple></w:p>'
  const { frame, paragraphs } = await open(page, field + p('Plain'))
  await clickAndPressWhileBusy(page, paragraphs.nth(1), ['Shift+F10'])
  const menu = frame.locator('.ctx-menu')
  await expect(menu).toBeVisible()
  // the menu of the old caret had every item off, so none took the focus
  await expect(menu.locator('.ctx-item:focus-visible')).toHaveCount(1)
  await expect(menu.getByText('Update Field')).toHaveCount(0)
})

test('Docs format pasted after a click on a busy page goes where the click was', async ({
  page,
}) => {
  const source = '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Source</w:t></w:r></w:p>'
  const { paragraphs } = await open(page, source + p('Target'))
  await page.keyboard.press('ControlOrMeta+Shift+c')
  // Word's own key on each system (docs-format-painter.spec.ts)
  const paste = process.platform === 'darwin' ? 'Meta+Shift+v' : 'Control+Alt+Shift+v'
  await clickAndPressWhileBusy(page, paragraphs.nth(1), [paste])
  await expect(paragraphs.nth(1).locator('strong')).toHaveText('Target')
})
