// SPDX-License-Identifier: Apache-2.0
// The Docs ribbon menus open under their trigger in a browser without anchor positioning
// (docs/spec/quality.md, Web platform). Every browser Playwright runs has anchor
// positioning, so the test takes the anchors away (`anchor-name: none` on the trigger
// wraps): each anchor() then has nothing to resolve, as in a browser without it, and only
// the plain rules and the ribbon layout's placement are left. A colour palette in a Page or
// Table menu also opens under that menu's trigger, stays there through a resize and closes on
// Escape.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { revealRibbonControl } from './docs-ribbon-helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
})

/** The open panel's box against its trigger wrap's box. */
async function placement(panel: Locator) {
  await expect(panel).toBeVisible()
  return panel.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const wrap = node.closest('.rb-split-wrap, .rb-color-wrap')!.getBoundingClientRect()
    return {
      top: box.top - wrap.bottom,
      left: box.left - wrap.left,
      inside: box.left >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
    }
  })
}

async function expectUnderTrigger(panel: Locator) {
  const { top, left, inside } = await placement(panel)
  expect(top).toBeGreaterThanOrEqual(0)
  expect(top).toBeLessThanOrEqual(8)
  expect(Math.abs(left)).toBeLessThanOrEqual(8)
  expect(inside).toBe(true)
}

async function withoutAnchors(frame: FrameLocator) {
  await frame.locator('body').evaluate((body) => {
    const style = body.ownerDocument.createElement('style')
    style.textContent = '.rb-split-wrap, .rb-color-wrap { anchor-name: none !important; }'
    body.ownerDocument.head.append(style)
  })
}

test('Docs ribbon menus open under their trigger without anchor positioning', async ({ page }) => {
  const frame = await editor(page, 'docs')
  await withoutAnchors(frame)
  // a menu: Line Spacing on Home
  const spacing = frame.locator('[data-paragraph-menu="spacing"]')
  await spacing.click()
  await expectUnderTrigger(frame.locator('[data-paragraph-group] .spacing-menu'))
  await page.keyboard.press('Escape')
  // a colour palette: Paragraph Shading on Home
  await frame.locator('[data-paragraph-menu="shading"]').click()
  await expectUnderTrigger(frame.locator('.docs-color-pop'))
  await page.keyboard.press('Escape')
  // a gallery on another tab: Insert → Table
  await frame.locator('[data-ribbon-tab="insert"]').click()
  await frame.locator('.rb-split-wrap').getByRole('button', { name: 'Table', exact: true }).click()
  await expectUnderTrigger(frame.locator('.table-picker'))
})

/** The open colour palette's box against its trigger button's box. */
async function paletteOffset(trigger: Locator, palette: Locator) {
  await expect(palette).toBeVisible()
  const button = (await trigger.boundingBox())!,
    box = (await palette.boundingBox())!
  return {
    top: box.y - (button.y + button.height),
    left: box.x - button.x,
    overlaps: box.x < button.x + button.width && box.x + box.width > button.x,
  }
}

/** Open a palette menu, check it sits under its trigger through a resize, close it with Escape. */
async function expectPaletteUnder(page: Page, frame: FrameLocator, trigger: Locator) {
  const palette = frame.locator('.docs-color-pop')
  await page.setViewportSize({ width: 1440, height: 900 })
  await revealRibbonControl(frame, trigger)
  await trigger.click()
  const before = await paletteOffset(trigger, palette)
  expect(before.top).toBeGreaterThanOrEqual(0)
  expect(before.top).toBeLessThanOrEqual(8)
  expect(before.overlaps).toBe(true)
  await page.setViewportSize({ width: 1600, height: 1000 })
  await expect
    .poll(async () => {
      const after = await paletteOffset(trigger, palette)
      return Math.max(Math.abs(after.top - before.top), Math.abs(after.left - before.left))
    })
    .toBeLessThanOrEqual(1)
  // the document keeps focus, and ProseMirror prevents the Escape: the ribbon still closes
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
}

test('Docs ribbon palettes in Page and Table menus open under their trigger and close on Escape', async ({
  page,
}) => {
  const frame = await editor(page, 'docs')
  // Design → Page Color
  await frame.locator('[data-ribbon-tab="design"]').click()
  await expectPaletteUnder(page, frame, frame.locator('[data-page-menu="pagecolor"]'))
  // a table for the Table Design tab: Insert → Table → 2 × 2
  await page.setViewportSize({ width: 1440, height: 900 })
  await frame.locator('[data-ribbon-tab="insert"]').click()
  await frame.locator('.rb-split-wrap').getByRole('button', { name: 'Table', exact: true }).click()
  await frame.locator('.table-picker button').nth(11).click()
  await expect(frame.locator('.editor-scroll .tiptap table')).toBeVisible()
  // the ribbon switches to Table Design by itself (a second click would collapse it)
  await expect(frame.locator('[data-ribbon-tab="tableDesign"]')).toHaveAttribute(
    'aria-selected',
    'true',
  )
  // Table Design → Shading and Border Color
  await expectPaletteUnder(page, frame, frame.locator('[data-table-menu="tableShading"]'))
  await expectPaletteUnder(page, frame, frame.locator('[data-table-menu="tableBorderColor"]'))
})
