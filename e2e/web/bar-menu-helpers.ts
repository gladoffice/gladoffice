// SPDX-License-Identifier: Apache-2.0
// The narrow top bar's Menu (docs/spec/shell.md, Header › Narrow bar): at 650 px and narrower
// every icon of the bar is a row of one Menu. These reach a bar control at any width.
import { expect, type Locator, type Page } from '@playwright/test'

/** whether the bar shows its Menu in place of its icons */
const narrowBar = (page: Page) => page.locator('#bar-menu-button').isVisible()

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

/** the AI button: the bar's, or on a narrow bar the Menu's row (docs/spec/shell.md, Header) */
async function pressAiButton(page: Page): Promise<void> {
  if (await narrowBar(page))
    await (await openBarMenu(page)).locator('a[href="#/ai-settings"]').click()
  else await page.locator('#ai-button').click()
}

/**
 * Opens the agent dock with its AI settings expanded: the AI button, then the settings'
 * summary where a provider is configured and they sit collapsed over the assistant.
 */
export async function openAiSettings(page: Page): Promise<void> {
  const dock = page.locator('#agent-dock')
  if (!(await dock.isVisible())) await pressAiButton(page)
  await expect(dock).toBeVisible()
  const details = page.locator('#ai-panel #settings-details')
  await expect(details).toBeAttached()
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click()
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
