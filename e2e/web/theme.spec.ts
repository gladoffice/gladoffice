// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { keepColorScheme } from './helpers'

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' })
  test.beforeEach(({ page, colorScheme }) => keepColorScheme(page, colorScheme))

  test('a first visit follows the system and shows the moon', async ({ page }) => {
    await page.goto('/')
    const button = page.locator('#theme-button')
    await expect(button).toHaveAccessibleName('Theme: dark')
    await expect(button.locator('svg')).toHaveAttribute('data-icon', 'moon')
    // Nothing chosen yet: the page keeps following the system setting.
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./)
  })

  test('a chosen theme is remembered across reloads', async ({ page }) => {
    await page.goto('/')
    await page.locator('#theme-button').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: light')
    await expect(page.locator('#theme-button svg')).toHaveAttribute('data-icon', 'sun')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button svg')).toHaveAttribute('data-icon', 'sun')
  })
})

test('the open shortcut hint names Ctrl outside macOS', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'Linux x86_64' })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  })
  await page.goto('/')
  await expect(page.locator('.keyboard-hint')).toHaveText('Ctrl+O')
})

test('the open shortcut hint names Command on macOS', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' })
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined })
  })
  await page.goto('/')
  await expect(page.locator('.keyboard-hint')).toHaveText('⌘ O')
})

// Records each theme reveal: the circle's keyframes and the editors' themes at the moment
// the new picture is taken (when the update callback settles).
async function recordReveals(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    if (window !== window.top || typeof document.startViewTransition !== 'function') return
    const log: { circle?: string; frames?: (string | undefined)[] }[] = []
    Object.assign(window, { __reveals: log })
    const start = document.startViewTransition.bind(document)
    document.startViewTransition = ((update: () => Promise<void> | void) => {
      const entry: (typeof log)[number] = {}
      log.push(entry)
      return start(async () => {
        await update()
        entry.frames = [...document.querySelectorAll('iframe')].map(
          (frame) => frame.contentDocument?.documentElement.dataset.theme,
        )
      })
    }) as typeof document.startViewTransition
    const animate = Element.prototype.animate
    Element.prototype.animate = function (keyframes, options) {
      const pseudo = typeof options === 'object' ? options.pseudoElement : undefined
      if (pseudo === '::view-transition-new(root)')
        log.at(-1)!.circle = String((keyframes as { clipPath: string[] }).clipPath[0])
      return animate.call(this, keyframes, options)
    }
  })
}

test('the theme spreads from the toggle in a circle', async ({ page }) => {
  await recordReveals(page)
  await page.goto('/')
  // an open editor takes the new theme before the new picture is taken
  await page.getByRole('button', { name: 'New Design', exact: true }).click()
  await expect(page.locator('iframe[data-editor-kind="design"]')).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const before = await page.locator('html').getAttribute('data-theme')
  await page.locator('#theme-button').click()
  const after = before === 'dark' ? 'light' : 'dark'
  await expect(page.locator('html')).toHaveAttribute('data-theme', after)
  const reveals = await page.evaluate(
    () => (window as unknown as { __reveals: { circle?: string; frames?: string[] }[] }).__reveals,
  )
  expect(reveals).toHaveLength(1)
  // the circle starts at the button, near the top right
  const [, x, y] = /^circle\(0% at ([\d.]+)% ([\d.]+)%\)$/.exec(reveals[0]!.circle ?? '') ?? []
  expect(Number(x)).toBeGreaterThan(80)
  expect(Number(y)).toBeLessThan(15)
  expect(reveals[0]!.frames?.length).toBeGreaterThan(0)
  for (const theme of reveals[0]!.frames ?? []) expect(theme).toBe(after)
})

test('with reduced motion the theme switches without a transition', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await recordReveals(page)
  await page.goto('/')
  await page.locator('#theme-button').click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', /light|dark/)
  expect(
    await page.evaluate(() => (window as unknown as { __reveals: unknown[] }).__reveals),
  ).toEqual([])
})
