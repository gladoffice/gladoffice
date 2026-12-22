// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { keepColorScheme } from './helpers'
import { themeControl } from './bar-menu-helpers'

test.describe('with a dark system theme', () => {
  test.use({ colorScheme: 'dark' })
  test.beforeEach(({ page, colorScheme }) => keepColorScheme(page, colorScheme))

  test('a first visit follows the system and shows the moon', async ({ page }) => {
    await page.goto('/')
    const button = page.locator('#theme-button')
    await expect(button).toHaveAccessibleName('Theme: dark')
    await expect(button.locator('svg:visible')).toHaveAttribute('data-icon', 'moon')
    // Nothing chosen yet: the page keeps following the system setting.
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./)
  })

  test('a chosen theme is remembered across reloads', async ({ page }) => {
    await page.goto('/')
    await page.locator('#theme-button').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button')).toHaveAccessibleName('Theme: light')
    await expect(page.locator('#theme-button svg:visible')).toHaveAttribute('data-icon', 'sun')
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    await expect(page.locator('#theme-button svg:visible')).toHaveAttribute('data-icon', 'sun')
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
  await expect(page.locator('.keyboard-hint')).toHaveText('⌘O')
})

// Records each theme reveal: the circle's keyframes and the editors' themes at the moment
// the new picture is taken (when the update callback settles).
async function recordReveals(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    if (window !== window.top || typeof document.startViewTransition !== 'function') return
    const log: {
      circle?: string
      endCircle?: string
      duration?: number
      easing?: string
      frames?: (string | undefined)[]
    }[] = []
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
      if (pseudo === '::view-transition-new(root)') {
        const entry = log.at(-1)!
        const clips = (keyframes as { clipPath: string[] }).clipPath
        entry.circle = clips[0]
        entry.endCircle = clips[1]
        if (typeof options === 'object') {
          entry.duration = Number(options.duration)
          entry.easing = options.easing
        }
      }
      return animate.call(this, keyframes, options)
    }
  })
}

test('the theme spreads from the toggle in a circle', async ({ page }) => {
  await recordReveals(page)
  await page.goto('/')
  // an open editor takes the new theme before the new picture is taken
  await page.locator('.create-card.design').click()
  await expect(page.locator('iframe[data-editor-kind="design"]')).toBeVisible()
  await expect(page.locator('.editor-panel:not([hidden]) .editor-loading')).toHaveCount(0, {
    timeout: 30_000,
  })
  const before = await page.locator('html').getAttribute('data-theme')
  await page.locator('#theme-button').click()
  const after = before === 'dark' ? 'light' : 'dark'
  await expect(page.locator('html')).toHaveAttribute('data-theme', after)
  const readReveals = () =>
    page.evaluate(
      () =>
        (window as unknown as { __reveals: { circle?: string; frames?: string[] }[] }).__reveals,
    )
  // The shell takes the theme before the transition's update ends (it still waits for the
  // editor frames), and the circle starts only once the transition is ready.
  await expect.poll(async () => (await readReveals())[0]?.circle).toBeDefined()
  const reveals = await readReveals()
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

test('static page themes spread from the toggle with Home timing', async ({ page }) => {
  await recordReveals(page)
  await page.addInitScript(() => localStorage.removeItem('gladoffice.ui.theme'))
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'no-preference' })
      for (const path of ['/', '/about', '/privacy', '/licenses', '/404.html']) {
        await page.goto(path)
        // Home fetches the circle's code after its first paint; a static page has it inline
        if (path === '/')
          await page.waitForFunction(() =>
            performance.getEntriesByType('resource').some(({ name }) => /middle-click/.test(name)),
          )
        // on a phone the theme switch is a row of the bar's Menu (shell.md, Header › Narrow bar)
        const button = await themeControl(page)
        // the Menu pops open (scale 0.8 to 1, topbar.css .menu-pop): measure its row where it
        // settles, as the click does, not mid-pop
        await button.evaluate((element) =>
          Promise.all(
            (element.closest('.menu-pop') ?? element).getAnimations().map((a) => a.finished),
          ),
        )
        const box = (await button.boundingBox())!
        await button.click()
        const next = colorScheme === 'light' ? 'dark' : 'light'
        await expect(page.locator('html')).toHaveAttribute('data-theme', next)
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                (window as unknown as { __reveals: { circle?: string }[] }).__reveals[0]?.circle,
            ),
          )
          .toMatch(/^circle\(0% at /)
        const reveal = await page.evaluate(
          () =>
            (
              window as unknown as {
                __reveals: { circle: string; endCircle: string; duration: number; easing: string }[]
              }
            ).__reveals[0]!,
        )
        expect(reveal.duration).toBe(520)
        expect(reveal.easing).toBe('cubic-bezier(0.4, 0, 0.2, 1)')
        const [, x, y] = /^circle\(0% at ([\d.]+)% ([\d.]+)%\)$/.exec(reveal.circle)!
        // View Transition group positions round the half-pixel button centre.
        expect(Math.abs((Number(x) * width) / 100 - (box.x + box.width / 2))).toBeLessThanOrEqual(1)
        expect(Math.abs((Number(y) * 844) / 100 - (box.y + box.height / 2))).toBeLessThanOrEqual(1)
        // the circle ends past the farthest corner from where it starts (a circle's
        // percentage is of the window's diagonal over the square root of two)
        const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
        const corner = Math.hypot(Math.max(cx, width - cx), Math.max(cy, 844 - cy))
        const reach = (corner / (Math.hypot(width, 844) / Math.SQRT2)) * 100
        expect(parseFloat(reveal.endCircle.slice(7))).toBeGreaterThanOrEqual(reach - 1)
        await expect(page.locator('html')).not.toHaveClass(/theme-reveal/)
        await expect(page.locator('.theme-reveal-origin')).toHaveCount(0)
        expect(await page.evaluate(() => localStorage.getItem('gladoffice.ui.theme'))).toBe(next)
      }
    }
  }
})

test('static page themes switch immediately with reduced motion or without View Transitions', async ({
  page,
}) => {
  await recordReveals(page)
  await page.addInitScript(() => {
    localStorage.removeItem('gladoffice.ui.theme')
    if (new URLSearchParams(location.search).has('no-transition'))
      Object.defineProperty(document, 'startViewTransition', { value: undefined })
  })
  for (const reduced of [true, false]) {
    await page.emulateMedia({
      reducedMotion: reduced ? 'reduce' : 'no-preference',
      colorScheme: 'light',
    })
    for (const path of ['/about', '/privacy', '/licenses', '/404.html']) {
      await page.goto(`${path}${reduced ? '' : '?no-transition'}`)
      await page.locator('#theme-button').click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      expect(
        await page.evaluate(() => (window as unknown as { __reveals: unknown[] }).__reveals),
      ).toEqual([])
      await expect(page.locator('.theme-reveal-origin')).toHaveCount(0)
      await page.locator('#theme-button').click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    }
  }
})
