// SPDX-License-Identifier: Apache-2.0
// Linked tabs (docs/spec/shell.md, Linked tabs; docs/spec/picture-editor.md, Linked tab): a
// picture of a design edited in its own tab, saved back into the design.
import { expect, test, type Page } from '@playwright/test'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import { dropFile, editor, fallbackFileApis } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** a design with one white picture, 200 × 150, dropped on Home */
async function designWithPicture(page: Page) {
  await page.goto('/')
  const src = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 200
    c.height = 150
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 200, 150)
    return c.toDataURL('image/png')
  })
  const doc = createDocument({ width: 800, height: 600 })
  const picture = createImage({ src, x: 100, y: 100, width: 400, height: 300, name: 'Harbour' })
  doc.pages[0]!.elements.push(picture)
  await dropFile(page, 'Holiday.glad', Buffer.from(JSON.stringify(doc)), 'application/vnd.gladoffice+json')
  const frame = await editor(page, 'design')
  const element = frame.locator(`.artboard-page-shell [data-el-id="${picture.id}"]`)
  await expect(element).toBeVisible()
  return { frame, element, src }
}

test('Edit picture opens in a new tab, Save updates the picture in the design, and undo there restores it', async ({
  page,
}) => {
  const { element, frame, src } = await designWithPicture(page)
  const shown = () => element.locator('img').first().getAttribute('src')
  expect(await shown()).toBe(src)
  await element.click()
  await element.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit picture in a new tab' }).click()

  // a Picture tab named after the design and the picture, with the chip back to the design
  const root = await editor(page, 'picture')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Holiday.glad')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Harbour.png')
  const chip = page.locator('.editor-panel:not([hidden]) [data-linked-chip]')
  await expect(chip).toHaveText('Linked to Holiday.glad')

  // a stroke, then Save: the design's picture changes, the tab is clean
  const canvas = root.locator('[data-pe-canvas]')
  await expect(canvas).toBeVisible()
  await root.locator('[data-pe-size]').fill('40')
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(page.locator('.tab[aria-selected="true"]')).toHaveAttribute('title', /Unsaved/)
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Picture updated from its editing tab')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Unsaved/)
  await expect.poll(shown).not.toBe(src)
  const edited = await shown()

  // the chip goes to the design, where Undo restores the picture and Redo brings it back
  await chip.click()
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Holiday.glad')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toContainText('Harbour')
  await frame.locator('.artboard-page-shell').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect.poll(shown).toBe(src)
  await page.keyboard.press('Control+y')
  await expect.poll(shown).toBe(edited)
})
