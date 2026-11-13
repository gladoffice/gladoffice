// SPDX-License-Identifier: Apache-2.0
// The Docs ribbon menus open under their trigger in a browser without anchor positioning
// (docs/spec/quality.md, Web platform). Every browser Playwright runs has anchor
// positioning, so the test takes the anchors away (`anchor-name: none` on the trigger
// wraps): each anchor() then has nothing to resolve, as in a browser without it, and only
// the plain rules and the ribbon layout's placement are left.
import { expect, test, type FrameLocator, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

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
