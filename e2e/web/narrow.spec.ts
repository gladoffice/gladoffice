// SPDX-License-Identifier: Apache-2.0
// Phones (TODO.md, narrow screens; user request 2026-10-10): every editor Claude owns opens
// at 390 × 844 with nothing scrolling sideways, every control on screen or in a row that
// slides, and its File menu inside the window. Docs and PDF have their own checks.
import { expect, test, type Frame, type Page } from '@playwright/test'
import { fallbackFileApis } from './helpers'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

const EDITORS = ['sheets', 'slides', 'design', 'web', 'code'] as const

/** What does not fit: sideways scrolling, and controls off screen outside a sliding row. */
async function misfits(frame: Frame | Page): Promise<string[]> {
  return frame.evaluate(() => {
    const found: string[] = []
    const w = window.innerWidth
    const root = document.scrollingElement!
    if (root.scrollWidth > w + 1) found.push(`scrolls sideways: ${root.scrollWidth} > ${w}`)
    const slides = (e: Element) => {
      for (let a = e.parentElement; a; a = a.parentElement) {
        const o = getComputedStyle(a).overflowX
        if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true
      }
      return false
    }
    for (const e of document.querySelectorAll('button, [role=button], input, select, [role=tab]')) {
      const box = e.getBoundingClientRect()
      if (!box.width || getComputedStyle(e).visibility === 'hidden') continue
      if ((box.right > w + 1 || box.left < -1) && !slides(e))
        found.push(`off screen: ${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim()}`)
    }
    // the phone's panel tabs: no label runs into the next
    for (const tab of document.querySelectorAll<HTMLElement>('[data-panel-tabs] > button'))
      if (tab.scrollWidth > tab.clientWidth + 1) found.push(`tab cut: ${tab.textContent?.trim()}`)
    return found
  })
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

for (const kind of EDITORS)
  test(`${kind} fits a phone and its File menu opens inside the window`, async ({ page }) => {
    await page.locator(`.create-card.${kind}`).click()
    const host =
      kind === 'code'
        ? page.locator('.editor-panel:not([hidden]) .editor-page[data-editor-kind="code"]')
        : page.locator(`iframe[data-editor-kind="${kind === 'web' ? 'design' : kind}"]`).last()
    await expect(host).toBeVisible({ timeout: 30_000 })
    const frame =
      kind === 'code' ? page.mainFrame() : (await (await host.elementHandle())!.contentFrame())!
    const trigger = frame.locator('.gladoffice-file-menu-trigger').first()
    await expect(trigger).toBeVisible({ timeout: 30_000 })
    await page.evaluate(() => document.fonts.ready)
    expect(await misfits(page.mainFrame())).toEqual([])
    if (kind !== 'code') expect(await misfits(frame)).toEqual([])

    await trigger.click()
    const menu = frame.locator('[role="menu"]').first()
    await expect(menu).toBeVisible()
    const box = (await menu.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(-1)
    expect(box.x + box.width).toBeLessThanOrEqual(390 + 1)
  })

test('Sheets dialogs fit a phone', async ({ page }) => {
  await page.locator('.create-card.sheets').click()
  const frame = page.frameLocator('iframe[data-editor-kind="sheets"]').last()
  await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 30_000 })
  // a cell in the grid takes the keyboard (the grid draws on canvases under overlays)
  await page.waitForTimeout(1500)
  await page.mouse.click(200, 520)
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f')
  const find = frame.locator('.find-replace-panel')
  await expect(find).toBeVisible()
  const box = (await find.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
})

for (const kind of ['slides', 'design'] as const)
  test(`${kind} dialogs fit a phone: Export and Print`, async ({ page }) => {
    await page.locator(`.create-card.${kind}`).click()
    const frame = page.frameLocator(`iframe[data-editor-kind="${kind}"]`).last()
    await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible({ timeout: 30_000 })
    /** the open dialog lies inside the window and nothing in it scrolls sideways */
    const fits = async (name: string) => {
      const dialog = frame.getByRole('dialog', { name })
      await expect(dialog).toBeVisible()
      const box = (await dialog.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
      expect(box.y + box.height).toBeLessThanOrEqual(844)
      expect(await dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
    await frame.getByRole('button', { name: 'Export', exact: true }).first().click()
    await fits('Export')
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Print/ }).click()
    await fits('Print')
  })
