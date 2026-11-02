// SPDX-License-Identifier: Apache-2.0
// Canvas navigation: a middle-button drag pans and never pastes (docs/spec/editors.md).
// Linux browsers paste the primary selection on a middle click; the paste that follows a
// middle press on the canvas adds nothing, while Ctrl/⌘+V still pastes.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.use({ viewport: { width: 1400, height: 900 } })

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'
const texts = '.artboard-viewport .artboard-page-shell [data-el-type="text"]'

const worldAt = (frame: FrameLocator) =>
  frame.locator('.artboard-world').evaluate((w) => {
    const r = w.getBoundingClientRect()
    return { x: r.left, y: r.top }
  })

async function openDesign(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Design', exact: true }).click()
  const frame = await editor(page, 'design')
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  // the editor takes the focus, as it has once the user works in it
  await page.mouse.click(view.x + 20, view.y + 20)
  return frame
}

/** a middle-button drag across the canvas; resolves once the page has moved */
async function middlePan(page: Page, frame: FrameLocator) {
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  const start = { x: view.x + view.width / 2, y: view.y + view.height / 2 }
  const before = await worldAt(frame)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(start.x + 60, start.y + 40, { steps: 4 })
  await page.mouse.up({ button: 'middle' })
  const after = await worldAt(frame)
  expect(Math.round(after.x - before.x)).toBe(60)
  expect(Math.round(after.y - before.y)).toBe(40)
}

test('Design: a middle-button drag pans and the paste it triggers adds nothing', async ({
  page,
}) => {
  const frame = await openDesign(page)
  const count = await frame.locator(texts).count()
  await middlePan(page, frame)
  // the primary-selection paste a Linux browser sends right after the middle release
  const cancelled = await frame.locator('body').evaluate(() => {
    const data = new DataTransfer()
    data.setData('text/plain', 'primary selection')
    const e = new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    })
    ;(document.activeElement ?? document.body).dispatchEvent(e)
    return e.defaultPrevented
  })
  expect(cancelled).toBe(true)
  await page.waitForTimeout(200)
  await expect(frame.locator(texts)).toHaveCount(count)
})

test('Design: Ctrl+V after a middle-button pan still pastes text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const frame = await openDesign(page)
  await frame
    .locator('body')
    .evaluate(() => navigator.clipboard.writeText('typed paste after a pan'))
  const count = await frame.locator(texts).count()
  await middlePan(page, frame)
  await page.keyboard.press(`${MOD}+V`)
  await expect(frame.locator(texts)).toHaveCount(count + 1)
  await expect(frame.locator(texts).last()).toContainText('typed paste after a pan')
})
