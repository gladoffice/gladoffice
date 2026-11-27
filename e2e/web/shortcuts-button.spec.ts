// SPDX-License-Identifier: Apache-2.0
// One Keyboard shortcuts button in every editor that lists its shortcuts, the last control
// before the bottom bar's Zoom out (the design editors' Present sits between the two),
// opening the shared list (docs/spec/editors.md, Keyboard shortcuts button).
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis, type Kind } from './helpers'

test.setTimeout(120_000)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** the control after the button: Zoom out, or Present (design editors), or Hand (the view tools) */
const between: Partial<Record<Kind, RegExp>> = {
  design: /^present$/i,
  image: /^hand/i,
  svg: /^pan/i,
}

const kinds: { kind: Kind; route: string }[] = [
  { kind: 'design', route: 'design' },
  { kind: 'image', route: 'image' },
  { kind: 'music', route: 'music' },
  { kind: 'docs', route: 'docs' },
  { kind: 'svg', route: 'svg' },
  // owner decision, 2026-11-20: Sheets and PDF too, with no key in the tooltip
  { kind: 'sheets', route: 'sheet' },
  { kind: 'pdf', route: 'pdf' },
]

for (const { kind, route } of kinds)
  test(`${kind}: the shortcuts button is the last control before Zoom out${kind === 'design' ? ' (Present between)' : between[kind] ? ' (the view tools between)' : ''} and opens the list`, async ({
    page,
  }) => {
    await page.goto(`/#/new/${route}`)
    const root = await editor(page, kind)
    const button = root.locator('[data-shortcuts-button]:visible')
    await expect(button).toHaveCount(1)
    await expect(button).toHaveAttribute(
      'title',
      kind === 'sheets' || kind === 'pdf' ? 'Keyboard shortcuts' : /\((\?|Ctrl\+\/|⌘\/)\)$/,
    )
    // the control right after it, in the same bar, is Zoom out; in the design editors Present,
    // in the image editor and SVG the view tools' Hand (editors.md; the zoom group loads after
    // the first open)
    await expect(root.locator('[data-zoom-group]')).toBeVisible()
    const next = await button.evaluate((el) => {
      const all = [...el.ownerDocument.querySelectorAll('button, [role="slider"]')].filter(
        (control) => (control as HTMLElement).offsetParent !== null,
      )
      return all[all.indexOf(el) + 1]?.getAttribute('aria-label')
    })
    expect(next).toMatch(between[kind] ?? /^zoom out$/i)
    await button.click()
    const list = root.locator('[data-shortcuts-dialog]')
    await expect(list).toBeVisible()
    await expect(list.locator('kbd').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
  })
