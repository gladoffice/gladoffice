// SPDX-License-Identifier: Apache-2.0
// Print in Slides (docs/spec/editors.md, Print).
import { expect, test } from '@playwright/test'
import { dropFile, editor, fallbackFileApis } from './helpers'
import { createDocument, createText } from '../../packages/artboard/src/utils/factory'

type Printed = Window & { printed?: number }

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.addInitScript(() => {
    // headless browsers print silently; count the calls instead
    ;(window as Printed).printed = 0
    window.print = () => void ((window as Printed).printed! += 1)
  })
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
})

test('print shows handouts, notes and ranges', async ({ page }) => {
  const frame = await editor(page, 'slides')
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  for (let i = 1; i < 7; i++) await frame.locator('[data-add-slide]').click()
  await expect(thumbs).toHaveCount(7)
  // notes on the first slide; the third one hidden
  await thumbs.first().click()
  await frame.getByRole('textbox', { name: 'Speaker notes' }).fill('Remember the demo')
  await thumbs.nth(2).click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Hide slide', exact: true }).click()

  // Ctrl/⌘+P in the shell reaches the editor's Print dialog
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ControlOrMeta+p')
  const dialog = frame.locator('[data-print-dialog]')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 6')

  // six handouts a page: the hidden slide stays out, then comes in
  await dialog.getByRole('button', { name: 'Handouts', exact: true }).click()
  await dialog.locator('[data-print-per-sheet]').getByRole('button', { name: '6' }).click()
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 1')
  await dialog.getByRole('switch', { name: 'Print hidden slides' }).click()
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 2')
  await expect(dialog.locator('[data-print-preview] [data-print-slide]')).toHaveCount(6)

  // Print sits in the dialog frame's actions row, outside the dialog's body
  const go = frame.locator('[data-print-go]')
  await go.click()
  const root = frame.locator('[data-print-root]')
  await expect(root.locator('[data-print-sheet]')).toHaveCount(2)
  await expect(root.locator('[data-print-slide]')).toHaveCount(7)
  await expect.poll(() => frame.locator('body').evaluate(() => (window as Printed).printed)).toBe(1)
  // on paper only the sheets show
  await page.emulateMedia({ media: 'print' })
  await expect(frame.locator('.artboard-root')).toBeHidden()
  await expect(root.locator('[data-print-sheet]').first()).toBeVisible()
  await page.emulateMedia({ media: 'screen' })

  // notes pages for a custom range; the dialog remembers the layout choices
  await frame.locator('.artboard-root').click({ position: { x: 5, y: 200 } })
  await page.keyboard.press('ControlOrMeta+p')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Notes pages', exact: true }).click()
  await dialog.getByRole('button', { name: 'Custom', exact: true }).click()
  await dialog.locator('[data-print-range]').fill('1')
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 1')
  await go.click()
  await expect(root.locator('[data-print-sheet]')).toHaveCount(1)
  await expect(root.locator('[data-print-notes]')).toHaveText('Remember the demo')
  await expect.poll(() => frame.locator('body').evaluate(() => (window as Printed).printed)).toBe(2)
})

test('a long outline preview lets the user scroll to its final line', async ({ page }) => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [
    createText({ text: 'Outline title', placeholder: 'title' }),
    createText({ text: Array.from({ length: 100 }, (_, i) => `Outline line ${i + 1}`).join('\n') }),
  ]
  await dropFile(
    page,
    'Long outline.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'slides')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Print…/ }).click()
  const dialog = frame.locator('[data-print-dialog]')
  await dialog.getByRole('button', { name: 'Outline', exact: true }).click()
  const scroll = dialog.locator('[data-print-preview] > div')
  const last = scroll.getByText('Outline line 100', { exact: true })
  await expect(last).toHaveCount(1)
  expect(await scroll.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)
  await scroll.hover()
  await expect
    .poll(async () => {
      // Firefox limits each wheel event to roughly one viewport. Keep scrolling.
      await page.mouse.wheel(0, 3000)
      const viewport = await scroll.boundingBox()
      const tail = await last.boundingBox()
      return (
        !!viewport &&
        !!tail &&
        tail.y >= viewport.y &&
        tail.y + tail.height <= viewport.y + viewport.height + 1
      )
    })
    .toBe(true)
  await expect(dialog.locator('[data-print-count]')).toHaveText('Page 1 of 1')
})
