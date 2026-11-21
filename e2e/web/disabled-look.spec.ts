// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Disabled controls: a disabled control looks disabled (greyed label
// and icon, no hover, the not-allowed cursor) in every editor and in the shell.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, openFile } from './helpers'
import { samplePdf } from './pdf-helpers'

const CONTROLS =
  'button, [role="button"], [role^="menuitem"], [role="option"], [role="tab"], select'

/** The opacity a control is painted with: its own times its ancestors'. */
const paintedOpacity = (control: Locator) =>
  control.evaluate((element) => {
    let opacity = 1
    for (let node: Element | null = element; node; node = node.parentElement)
      opacity *= Number(getComputedStyle(node).opacity)
    return opacity
  })

/**
 * Every visible disabled control under `scope` is dimmed well below an enabled one, shows
 * no pointer, and hovering the first does not change its background.
 */
async function expectDisabledLook(page: Page, scope: Locator) {
  const disabled = scope
    .locator(CONTROLS)
    .and(scope.locator(':disabled, [aria-disabled="true"]'))
    .filter({ visible: true })
  await expect(disabled.first()).toBeVisible()
  const enabled = scope
    .locator(CONTROLS)
    .and(scope.locator(':not(:disabled):not([aria-disabled="true"])'))
    .filter({ visible: true })
    .first()
  const enabledOpacity = await paintedOpacity(enabled)
  expect(enabledOpacity).toBeGreaterThan(0.9)
  const count = await disabled.count()
  for (let index = 0; index < count; index++) {
    const control = disabled.nth(index)
    const name = await control.evaluate(
      (element) =>
        element.getAttribute('aria-label') ??
        element.getAttribute('data-tip') ??
        element.textContent,
    )
    expect(await paintedOpacity(control), `${name} is dimmed`).toBeLessThanOrEqual(
      enabledOpacity * 0.5,
    )
    expect(
      await control.evaluate((element) => getComputedStyle(element).cursor),
      `${name} shows not-allowed`,
    ).toBe('not-allowed')
  }
  const first = disabled.first()
  const background = () => first.evaluate((element) => getComputedStyle(element).backgroundColor)
  const before = await background()
  await first.hover({ force: true })
  await page.waitForTimeout(250) // past the hover transitions
  expect(await background(), 'hovering a disabled control changes nothing').toBe(before)
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('PDF: disabled ribbon controls look disabled', async ({ page }) => {
  await openFile(page, samplePdf)
  const frame = await editor(page, 'pdf')
  await frame.getByRole('tab', { name: 'Edit', exact: true }).click()
  await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expectDisabledLook(page, frame.locator('body'))
})

test('Docs: disabled ribbon controls look disabled', async ({ page }) => {
  await page.getByRole('link', { name: 'New Doc', exact: true }).click()
  const frame = await editor(page, 'docs')
  await frame.getByRole('tab', { name: 'Review', exact: true }).click()
  await expectDisabledLook(page, frame.locator('body'))
})

test('Sheets: disabled ribbon controls look disabled', async ({ page }) => {
  await page.getByRole('link', { name: 'New Sheet', exact: true }).click()
  const frame = await editor(page, 'sheets')
  await expectDisabledLook(page, frame.locator('.ribbon-tabs'))
})

for (const [kind, link] of [
  ['Slides', 'New presentation'],
  ['Design', 'New Design'],
  ['Website & App', 'New Website'],
] as const) {
  test(`${kind}: disabled ribbon controls look disabled`, async ({ page }) => {
    await page.getByRole('link', { name: link, exact: true }).click()
    const frame = await editor(page, kind === 'Slides' ? 'slides' : 'design')
    await expect(frame.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
    await expectDisabledLook(page, frame.locator('body'))
  })
}

test('Music: disabled ribbon controls look disabled', async ({ page }) => {
  await page.getByRole('link', { name: 'New Score', exact: true }).click()
  const music = await editor(page, 'music')
  await expect(music.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled()
  await expectDisabledLook(page, music)
})

// Code & Text has no control that can be unavailable; its tab's menu is the shell's.
test('Shell: disabled menu entries look disabled', async ({ page }) => {
  await page.getByRole('link', { name: 'New Text', exact: true }).click()
  await editor(page, 'code')
  await page.locator('.tab[aria-selected="true"]').click({ button: 'right' })
  await expectDisabledLook(page, page.locator('.tab-menu-panel'))
})
