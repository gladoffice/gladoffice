// SPDX-License-Identifier: Apache-2.0
// Paste a table (docs/spec/conversions.md, Slides and Design): a table copied from a web
// page pastes onto a slide as one table element, in one undo step.
import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import {
  allowClipboard,
  clipboardTestOptions,
  editor,
  fallbackFileApis,
  openFile,
  repoRoot,
} from './helpers'

const blank = resolve(repoRoot, 'fixtures/blank/blank.pptx')
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test.use(clipboardTestOptions)

test('a table copied from a web page pastes as a table', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  const table = frame.locator('[data-el-type="table"]:not([data-page-thumb] *)')
  await expect(table).toHaveCount(0)
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)

  // what a browser puts on the clipboard for a copied web table: HTML and the same as TSV
  const cancelled = await frame.locator('body').evaluate(() => {
    const data = new DataTransfer()
    data.setData(
      'text/html',
      '<meta charset="utf-8"><table><thead><tr><th>Region</th><th>Sales</th></tr></thead>' +
        '<tbody><tr><td>North</td><td><img src="https://example.com/x.png">12</td></tr>' +
        '<tr><td colspan="2">Total</td></tr></tbody></table>',
    )
    data.setData('text/plain', 'Region\tSales\nNorth\t12\nTotal\n')
    const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
    // set directly: Firefox ignores `clipboardData` in the event's init and gives a
    // synthetic paste an empty one (a real paste carries the system clipboard)
    Object.defineProperty(e, 'clipboardData', { value: data })
    ;(document.activeElement ?? document.body).dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(cancelled).toBe(true)
  await expect(table).toHaveCount(1)
  await expect(table.locator('[data-cell="0:0"]')).toContainText('Region')
  await expect(table.locator('[data-cell="1:1"]')).toContainText('12')
  await expect(table.locator('[data-cell="2:0"]')).toContainText('Total')
  // one element, no picture or text box beside it, and no markup
  await expect(frame.locator('[data-el-type="image"]:not([data-page-thumb] *)')).toHaveCount(0)
  await expect(table.locator('img')).toHaveCount(0)

  // one undo step takes it away
  await page.keyboard.press(`${MOD}+z`)
  await expect(table).toHaveCount(0)
})

test('words copied elsewhere after a box paste as words', async ({ page, context }) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  const texts = frame.locator('.artboard-viewport .artboard-page-shell [data-el-type="text"]')
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)
  const write = (text: string) =>
    frame.locator('body').evaluate((_, text) => navigator.clipboard.writeText(text), text)

  await write('A box')
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(1)
  await page.keyboard.press('Escape')
  await texts.first().click()
  await page.keyboard.press(`${MOD}+C`)
  await write('Newer words')
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(2)
  await expect(texts.last()).toContainText('Newer words')
})

test('a box copied last pastes onto the slide chosen in the rail, a slide copied last as a slide', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  const texts = frame.locator('.artboard-viewport .artboard-page-shell [data-el-type="text"]', {
    hasText: 'Moving box',
  })
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await frame.locator('[data-add-slide]').click()
  await expect(thumbs).toHaveCount(2)
  await thumbs.first().click()
  await expect(thumbs.first()).toHaveAttribute('aria-current', 'true')
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)
  await frame.locator('body').evaluate(() => navigator.clipboard.writeText('Moving box'))
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(1)
  await page.keyboard.press('Escape')
  await texts.first().click()
  await page.keyboard.press(`${MOD}+C`)

  await thumbs.nth(1).click()
  await expect(texts).toHaveCount(0)
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(1)
  await expect(thumbs).toHaveCount(2)

  await thumbs.first().click()
  await expect(thumbs.first()).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press(`${MOD}+C`)
  await page.keyboard.press(`${MOD}+V`)
  await expect(thumbs).toHaveCount(3)
})

test('text copied in another program after a slide pastes in the rail as text, not the slide', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
  await openFile(page, blank)
  const frame = await editor(page, 'slides')
  const texts = frame.locator('.artboard-viewport .artboard-page-shell [data-el-type="text"]')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await thumbs.first().click()
  await expect(thumbs.first()).toBeFocused()
  await page.keyboard.press(`${MOD}+C`)
  await frame.locator('body').evaluate(() => navigator.clipboard.writeText('Newer words'))
  await thumbs.first().click()
  await expect(thumbs.first()).toBeFocused()
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts.filter({ hasText: 'Newer words' })).toHaveCount(1)
  await expect(thumbs).toHaveCount(1)
})

test('Paste in the menu names the keys where the browser refuses the clipboard, and pastes no older box', async ({
  page,
  context,
}) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  const texts = frame.locator('.artboard-viewport .artboard-page-shell [data-el-type="text"]')
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)
  await frame.locator('body').evaluate(() => navigator.clipboard.writeText('A box'))
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(1)
  await page.keyboard.press('Escape')
  const choose = async (item: RegExp) => {
    await texts.first().click({ button: 'right' })
    await frame.getByRole('menuitem').filter({ hasText: item }).click()
  }
  await choose(/^\s*Copy(?! style)/)
  await frame.locator('body').evaluate(() => {
    navigator.clipboard.read = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await choose(/^\s*Paste(?! style)/)
  await expect(frame.getByText(/^Press .+ to paste$/)).toBeVisible()
  await expect(texts).toHaveCount(1)
})

// WebKit fires copy only from an editable focus (docs/spec/editors/design-editing.md, Canvas
// clipboard keys in Safari): without the copy event the older table stays on the clipboard
// and pastes instead of the copied box
test('a box copied with Ctrl+C pastes over an older table on the clipboard', async ({
  page,
  context,
  browserName,
}) => {
  await allowClipboard(context)
  await fallbackFileApis(page)
  await page.goto('/')
  await page.locator('.create-card.design').click()
  const frame = await editor(page, 'design')
  const texts = frame.locator('.artboard-viewport .artboard-page-shell [data-el-type="text"]')
  const tables = frame.locator('.artboard-viewport .artboard-page-shell [data-el-type="table"]')
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)
  const write = (text: string) =>
    frame.locator('body').evaluate((_, text) => navigator.clipboard.writeText(text), text)

  await write('Copied box')
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(1)
  // a click on the selected box would start typing in it
  await page.keyboard.press('Escape')
  await texts.first().click()
  await write('Region\tSales\nNorth\t12\n')
  const body = frame.locator('body')
  // on the window, after the canvas's own copy listener, which marks the clipboard
  await body.evaluate(() =>
    window.addEventListener(
      'copy',
      (e) => {
        document.body.dataset.marked = String(
          !!e.clipboardData?.types.includes('application/x-gladoffice-elements'),
        )
      },
      { once: true },
    ),
  )
  await page.keyboard.press(`${MOD}+C`)
  await expect(body).toHaveAttribute('data-marked', 'true')
  // Playwright's Linux WebKit drops a clipboard write of only the editor's own type, so the
  // table stays there; Safari keeps it
  if (browserName === 'webkit') return
  await page.keyboard.press(`${MOD}+V`)
  await expect(texts).toHaveCount(2)
  await expect(texts.last()).toContainText('Copied box')
  await expect(tables).toHaveCount(0)
})
