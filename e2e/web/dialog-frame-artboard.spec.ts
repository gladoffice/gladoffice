// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, UI consistency: One dialog frame. The artboard island states the shared
// frame in its own Modal (it does not load dialog-frame.css): Slides' Export and Design's Resize.
import { expect, test, type FrameLocator, type Locator } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

async function expectFrame(dialog: Locator) {
  await expect(dialog).toBeVisible()
  const m = await dialog.evaluate((node) => {
    const box = (el: Element | null) => el!.getBoundingClientRect()
    const css = getComputedStyle(node)
    const title = node.querySelector('.gladoffice-dialog-title')!
    const close = node.querySelector('.gladoffice-dialog-close')!
    const header = node.querySelector('.gladoffice-dialog-header')!
    const rows = node.querySelectorAll('.gladoffice-dialog-actions')
    const actions = rows[rows.length - 1]!
    const buttons = [...actions.querySelectorAll('button')]
    const last = buttons.at(-1)!
    // the kind colour, resolved where the dialog is
    const probe = document.createElement('span')
    probe.style.color = 'var(--accent)'
    node.append(probe)
    const kind = getComputedStyle(probe).color
    probe.remove()
    const d = box(node)
    return {
      radius: css.borderTopLeftRadius,
      border: [css.borderTopWidth, css.borderTopStyle],
      // the room between the border and the content: above the title bar, at its start, below the actions
      top: box(header).top - d.top - 1,
      start: box(title).left - d.left - 1,
      bottom: d.bottom - 1 - box(actions).bottom,
      titleSize: getComputedStyle(title).fontSize,
      titleWeight: getComputedStyle(title).fontWeight,
      close: [box(close).width, box(close).height],
      closeAfterTitle: box(close).left >= box(title).right,
      // the close button's end, from the inner edge (its -6px margin reaches into the padding)
      closeEnd: d.right - 1 - 20 - box(close).right,
      actionsEnd: d.right - 1 - 20 - box(last).right,
      primaryLast: last.classList.contains('gladoffice-dialog-primary'),
      primaryCount: actions.querySelectorAll('.gladoffice-dialog-primary').length,
      primary: getComputedStyle(last).backgroundColor,
      kind,
      buttonHeight: box(last).height,
    }
  })
  expect(m.radius).toBe('10px')
  expect(m.border).toEqual(['1px', 'solid'])
  expect(Math.round(m.top)).toBe(20)
  expect(Math.round(m.start)).toBe(20)
  expect(Math.round(m.bottom)).toBe(20)
  expect(m.titleSize).toBe('15px')
  expect(m.titleWeight).toBe('600')
  // WebKit at a 2x device scale lays the close button out at 27.999996 px
  expect(m.close.map(Math.round)).toEqual([28, 28])
  expect(m.closeAfterTitle).toBe(true)
  expect(Math.round(m.closeEnd)).toBe(-6)
  expect(Math.abs(m.actionsEnd)).toBeLessThan(1)
  expect(m.primaryLast).toBe(true)
  expect(m.primaryCount).toBe(1)
  expect(m.primary).toBe(m.kind)
  expect(m.buttonHeight).toBeGreaterThanOrEqual(32)
}

async function closes(dialog: Locator, frame: FrameLocator) {
  await dialog.locator('.gladoffice-dialog-close').click()
  await expect(frame.locator('dialog[open]')).toHaveCount(0)
}

test('Slides: Export uses the shared dialog frame', async ({ page }) => {
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Export', exact: true }).first().click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await expectFrame(dialog)
  await closes(dialog, frame)
})

test('Design: Resize design uses the shared dialog frame', async ({ page }) => {
  await page.getByRole('link', { name: 'New Design', exact: true }).click()
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: 'Resize design', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'Resize design' })
  await expectFrame(dialog)
  await closes(dialog, frame)
})
