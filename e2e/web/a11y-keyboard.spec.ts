// SPDX-License-Identifier: Apache-2.0
// Keyboard regressions of the interface (docs/spec/accessibility.md, Keyboard regressions): the
// skip link, the tab strip without nested controls, Escape and focus return in the File menu,
// and no keyboard trap in any editor. The test names are the acceptance list in the spec.
import { expect, test, type Page } from '@playwright/test'
import { homeCardRegistry, type HomeCardEntry } from '../../apps/web/src/shell-registry'
import { editor, fallbackFileApis, feature3d, featureSvg, featureVideo } from './helpers'

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** where the keyboard focus is: the shell, or inside the open editor (its frame or its element) */
function focusPlace(page: Page): Promise<'shell' | 'editor' | 'body'> {
  return page.evaluate(() => {
    const active = document.activeElement
    if (!active || active === document.body) return 'body'
    const panel = document.querySelector('.editor-panel:not([hidden])')
    return panel?.contains(active) ? 'editor' : 'shell'
  })
}

/** the class of the focused element, followed into the editor's frame */
function focusedClass(page: Page): Promise<string> {
  return page.evaluate(() => {
    let element = document.activeElement
    while (element instanceof HTMLIFrameElement && element.contentDocument)
      element = element.contentDocument.activeElement
    return element ? String(element.className) : ''
  })
}

test('the skip link is the first Tab stop and moves the focus into the open editor', async ({
  page,
}) => {
  await page.goto('./')
  await page.locator('.create-card.docs').click()
  await editor(page, 'docs')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Tab')
  const skip = page.locator('.skip-link')
  await expect(skip).toBeFocused()
  await expect(skip).toHaveText('Skip to editor')
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  expect(await focusPlace(page)).toBe('editor')
  expect(await focusedClass(page)).toContain('gladoffice-file-menu-trigger')
})

test("the skip link on Home moves the focus to Home's content", async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('.create-card').first()).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.locator('.skip-link')
  await expect(skip).toBeFocused()
  await expect(skip).toHaveText('Skip to content')
  await page.keyboard.press('Enter')
  await expect(page.locator('#panels')).toBeFocused()
  // the next Tab lands in Home, past the top bar
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('#panels'))).toBe(true)
})

test('the tab close icon is not a nested control and Delete closes the tab', async ({ page }) => {
  await page.goto('./')
  await page.locator('.create-card.code').click()
  await editor(page, 'code')
  const tab = page.locator('.tab[aria-selected="true"]')
  await expect(tab.locator('.tab-close')).toHaveAttribute('aria-hidden', 'true')
  await expect(tab.locator('[role="button"], button, [tabindex]')).toHaveCount(0)
  await tab.focus()
  await page.keyboard.press('Delete')
  await expect(page.locator('.tab')).toHaveCount(0)
})

const on = { svg: featureSvg, video: featureVideo, '3d': feature3d }
const cards = (homeCardRegistry as readonly HomeCardEntry[]).filter(
  (card) => !card.feature || on[card.feature],
)

for (const card of cards) {
  test(`${card.id}: Escape closes the File menu and the focus returns to File`, async ({
    page,
  }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    const root = await editor(page, card.kind)
    const file = root.locator('.gladoffice-file-menu-trigger')
    await file.focus()
    await page.keyboard.press('Enter')
    await expect(root.getByRole('menu').first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(root.getByRole('menu')).toHaveCount(0)
    await expect(file).toBeFocused()
  })

  test(`${card.id}: Tab leaves the editor and Shift+Tab comes back to the shell`, async ({
    page,
  }) => {
    await page.goto('./')
    await page.locator(`.create-card.${card.id}`).click()
    const root = await editor(page, card.kind)
    // Shift+Tab from File goes back to the shell's top bar
    await root.locator('.gladoffice-file-menu-trigger').focus()
    await page.keyboard.press('Shift+Tab')
    expect(await focusPlace(page)).not.toBe('editor')
    // Tab from File walks through the editor and out of it: no keyboard trap. A text surface
    // that takes Tab (a code editor's indent) lets it go after Escape (accessibility.md)
    await root.locator('.gladoffice-file-menu-trigger').focus()
    let left = false
    for (let i = 0; i < 400 && !left; i++) {
      const before = await focusedClass(page)
      await page.keyboard.press('Tab')
      if ((await focusedClass(page)) === before && before.includes('cm-content'))
        await page.keyboard.press('Escape')
      left = (await focusPlace(page)) !== 'editor'
    }
    expect(left).toBe(true)
  })
}
