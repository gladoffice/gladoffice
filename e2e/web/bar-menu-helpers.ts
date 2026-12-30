// SPDX-License-Identifier: Apache-2.0
// The narrow top bar's Menu (docs/spec/shell.md, Header › Narrow bar): at 650 px and narrower
// every icon of the bar is a row of one Menu. These reach a bar control at any width.
import { expect, type Locator, type Page } from '@playwright/test'
import { appMounted } from './helpers'

/** whether the bar shows its Menu in place of its icons (the first paint has neither) */
export const narrowBar = async (page: Page) => {
  await appMounted(page)
  return page.locator('#bar-menu-button').isVisible()
}

/** opens the Menu and returns its list */
export async function openBarMenu(page: Page): Promise<Locator> {
  const list = page.locator('#bar-menu-list')
  // the button says whether it is open (the list can still be fading out)
  const button = page.locator('#bar-menu-button')
  if ((await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await expect(list).toBeVisible()
  return list
}

/** opens one of the Menu's submenus and returns it */
export async function openBarSubmenu(page: Page, id: 'info' | 'language'): Promise<Locator> {
  const list = await openBarMenu(page)
  const submenu = page.locator(`#bar-menu-${id}`)
  const row = list.locator(`[aria-controls="bar-menu-${id}"]`)
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click()
  await expect(submenu).toBeVisible()
  return submenu
}

/** the theme switch: the bar's button, or on a narrow bar the Menu's row (the Menu open) */
export async function themeControl(page: Page): Promise<Locator> {
  if (!(await narrowBar(page))) return page.locator('#theme-button')
  return (await openBarMenu(page)).locator('[data-theme-item]')
}

/** the language list, open: the bar's language menu, or on a narrow bar the Menu's submenu */
export async function openLanguageList(page: Page): Promise<Locator> {
  if (await narrowBar(page)) return openBarSubmenu(page, 'language')
  await page.locator('#language-button').click()
  const list = page.locator('.language-menu [role="menu"]')
  await expect(list).toBeVisible()
  return list
}

/**
 * Waits for the open language list's entrance to end before a link in it is clicked with
 * scripts disabled: Playwright's WebKit never ends the stability check of a click begun while
 * the list still scales in (docs/testing/e2e.md, WebKit under Playwright). Polled: with scripts
 * disabled, Firefox never settles a page promise such as `finished`.
 */
export async function waitForLanguageMenu(page: Page): Promise<void> {
  const list = page.locator('.language-list')
  await expect(list).toBeVisible()
  await expect
    .poll(() =>
      list.evaluate(
        (element) =>
          element.getAnimations().filter((animation) => animation.playState !== 'finished').length,
      ),
    )
    .toBe(0)
}

/** the AI button: the bar's, or on a narrow bar the Menu's row (docs/spec/shell.md, Header) */
/** The AI button, or its row in the Menu where the bar is narrow. */
export async function pressAiButton(page: Page): Promise<void> {
  if (await narrowBar(page)) {
    await (await openBarMenu(page)).locator('a[href="#/ai-settings"]').click()
    // the row closes the Menu a task after its click (bar-menu.ts), which the opening dock
    // delayed on GitHub's runner: the next openBarMenu took the closing Menu for an open one
    await expect(page.locator('#bar-menu-button')).toHaveAttribute('aria-expanded', 'false')
  } else await page.locator('#ai-button').click()
}

/** Opens the agent dock on its key tab, which holds the AI settings. */
export async function openAiSettings(page: Page): Promise<void> {
  const dock = page.locator('#agent-dock')
  if (!(await dock.isVisible())) await pressAiButton(page)
  await expect(dock).toBeVisible()
  // the key tab holds the AI settings (shell.md, Agent dock › One AI button, two tabs)
  const key = page.locator('#agent-dock-key-tab')
  if ((await key.getAttribute('aria-selected')) !== 'true') await key.click()
  await expect(page.locator('#ai-panel #provider')).toBeVisible()
}

/**
 * Picks an entry of the AI settings' Provider menu, the shared Select (docs/spec/shell.md,
 * Selects are our own), inside `scope` (the AI panel or the agent dock).
 */
export async function chooseProvider(scope: Locator, value: string): Promise<void> {
  await scope.locator('#provider').click()
  await scope.locator(`[role="option"][data-value="${value}"]`).click()
  await expect(scope.locator('#provider')).toHaveAttribute('aria-expanded', 'false')
}

/** Closes the agent dock with the AI button, as a person would. */
export async function closeAiDock(page: Page): Promise<void> {
  const dock = page.locator('#agent-dock')
  if (await dock.isVisible()) await pressAiButton(page)
  await expect(dock).toBeHidden()
}
