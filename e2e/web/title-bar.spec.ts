// SPDX-License-Identifier: Apache-2.0
// The top bar as the window's title bar (docs/spec/shell.md, Header, The bar is the title
// bar). Playwright can neither install the app nor open the window controls overlay, so the
// overlay is a stand-in for `navigator.windowControlsOverlay` (its `env(titlebar-area-*)`
// stays unset and the bar falls back to the area the page read), and the desktop app is a
// stand-in for Tauri's IPC entry point.
import { expect, test, type Page } from '@playwright/test'
import arStrings from '../../apps/web/src/i18n/ar'
import { en as enStrings } from '../../apps/web/src/i18n/en'

test.use({ viewport: { width: 1280, height: 800 } })

const BRAND = '#3276cd'
const themeColor = (page: Page) => page.locator('meta[name="theme-color"]').getAttribute('content')
const appRegion = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).getPropertyValue('-webkit-app-region'))
const box = async (page: Page, selector: string) =>
  (await page.locator(selector).first().boundingBox())!

async function start(page: Page, theme: 'light' | 'dark' = 'light', lang = 'en'): Promise<void> {
  await page.addInitScript(
    ([theme, lang]) => {
      localStorage.setItem('gladoffice.ui.theme', theme!)
      localStorage.setItem('gladoffice.ui.language', lang!)
    },
    [theme, lang],
  )
  await page.goto('/')
  await expect(page.locator('.shell-bar')).toBeVisible()
}

/** The installed app's overlay: the browser's buttons take the window's last 200 px. */
async function fakeOverlay(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class Overlay extends EventTarget {
      visible = true
      getTitlebarAreaRect() {
        return this.visible ? new DOMRect(0, 0, innerWidth - 200, 33) : new DOMRect(0, 0, 0, 0)
      }
      turn(visible: boolean) {
        this.visible = visible
        this.dispatchEvent(new Event('geometrychange'))
      }
    }
    Object.defineProperty(navigator, 'windowControlsOverlay', { value: new Overlay() })
  })
}

test('in a browser tab the top bar has no window buttons and no drag region', async ({ page }) => {
  await start(page)
  await expect(page.locator('.window-controls')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.dataset.titleBarOverlay)).toBe(
    undefined,
  )
  expect(await appRegion(page, '.shell-bar')).not.toBe('drag')
  expect(await themeColor(page)).toBe(BRAND)
  // the bar's own padding at both ends
  const bar = await box(page, '.shell-bar')
  const github = await box(page, '#github-link')
  expect(Math.round(bar.x + bar.width - (github.x + github.width))).toBe(24)
})

test("with the window controls overlay on the tab row stays clear of the browser's buttons and returns when it is turned off", async ({
  page,
  browserName,
}) => {
  // only Chromium installs a web app with the overlay and knows app-region
  test.skip(browserName !== 'chromium', 'the window controls overlay is Chromium-only')
  await fakeOverlay(page)
  await start(page)
  const width = 1280
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await page.locator('#theme-button').click()
    // a view transition applies the theme after the click
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    await expect(page.locator('html')).toHaveAttribute('data-title-bar-overlay', '')
    // every control ends before the browser's buttons, with the bar's 16 px to spare
    const github = await box(page, '#github-link')
    expect(Math.round(github.x + github.width), theme).toBe(width - 200 - 16)
    // the empty parts drag the window, the controls do not
    expect(await appRegion(page, '.shell-bar'), theme).toBe('drag')
    for (const control of [
      '.brand',
      '#language-button',
      '#theme-button',
      '#info-button',
      '#download-button',
      '#settings-button',
    ])
      expect(await appRegion(page, control), `${theme} ${control}`).toBe('no-drag')
    // the browser's buttons sit on the bar's own background
    const chrome = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--chrome-bg').trim(),
    )
    await expect.poll(() => themeColor(page), theme).toBe(chrome)
  }
  // an open menu would not hear the press that closes it on a drag region
  await page.locator('#language-button').click()
  await expect(page.locator('.language-menu[open]')).toHaveCount(1)
  expect(await appRegion(page, '.shell-bar')).toBe('no-drag')
  await page.keyboard.press('Escape')
  await expect(page.locator('.language-menu[open]')).toHaveCount(0)

  // the user turns the overlay off: the normal bar returns
  await page.evaluate(() =>
    (
      navigator as unknown as { windowControlsOverlay: { turn(v: boolean): void } }
    ).windowControlsOverlay.turn(false),
  )
  await expect(page.locator('html')).not.toHaveAttribute('data-title-bar-overlay')
  const github = await box(page, '#github-link')
  expect(Math.round(github.x + github.width)).toBe(width - 24)
  expect(await appRegion(page, '.shell-bar')).not.toBe('drag')
  expect(await themeColor(page)).toBe(BRAND)
})

/** The desktop app on Windows or Linux: its preload answering the shell's calls. */
async function fakeDesktop(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // a browser on macOS (the CI runner) says Macintosh; this window is Linux's
    Object.defineProperty(navigator, 'userAgent', {
      get: () => 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)',
    })
    const calls: string[] = []
    let maximized = false
    let heard: (payload: unknown) => void = () => {}
    Object.assign(window, {
      __windowCalls: calls,
      // Electron's preload
      gladofficeDesktop: {
        on(event: string, listener: (payload: unknown) => void) {
          if (event === 'window-maximized') heard = listener
          return () => undefined
        },
        computePort: () => new Promise(() => {}),
        async invoke(command: string) {
          calls.push(command)
          if (command === 'window_is_maximized') return maximized
          if (command === 'window_toggle_maximize') heard((maximized = !maximized))
          if (command === 'get_launch_files') return []
          if (command === 'bridge_receive') return new Promise(() => {})
          return null
        },
      },
    })
  })
}

test("where the system draws the desktop window's buttons, the bar draws none and dialogs open below them", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the desktop app is Chromium (Electron)')
  // Windows: titleBarOverlay shows as the window controls overlay
  await fakeDesktop(page)
  await fakeOverlay(page)
  // a short window, which the dialog fills
  await page.setViewportSize({ width: 1280, height: 480 })
  await start(page)
  await expect(page.locator('html')).toHaveAttribute('data-title-bar-overlay', '')
  await expect(page.locator('.window-controls')).toHaveCount(0)
  const settings = await box(page, '#settings-button')
  expect(settings.x + settings.width).toBeLessThanOrEqual(1280 - 200)
  await page.locator('#settings-button').click()
  await expect(page.locator('dialog.settings-dialog')).toBeVisible()
  const close = await box(page, 'dialog.settings-dialog .gladoffice-dialog-close')
  expect(close.y).toBeGreaterThanOrEqual(33)
})

test('the desktop window buttons end the bar in both themes and text directions', async ({
  page,
  browserName,
}) => {
  // the desktop app is Chromium (Electron), and only Chromium knows app-region
  test.skip(browserName !== 'chromium', 'the desktop app and app-region are Chromium-only')
  await fakeDesktop(page)
  for (const [theme, lang] of [
    ['light', 'en'],
    ['dark', 'ar'],
  ] as const) {
    await start(page, theme, lang)
    const rtl = lang === 'ar'
    await expect(page.locator('html')).toHaveAttribute('data-window-frame', 'own')
    expect(await appRegion(page, '.shell-bar')).toBe('drag')
    const buttons = page.locator('.window-control')
    await expect(buttons).toHaveCount(3)
    const bar = await box(page, '.shell-bar')
    const rects = await Promise.all((await buttons.all()).map((button) => button.boundingBox()))
    // the bar's full height, 46 px wide, Close flush with the window's edge (left in RTL)
    for (const rect of rects) {
      expect(Math.round(rect!.width)).toBe(46)
      expect(Math.round(rect!.y)).toBe(Math.round(bar.y))
      expect(rect!.height).toBeGreaterThanOrEqual(bar.height - 1)
    }
    const close = rects[2]!
    if (rtl) expect(Math.round(close.x)).toBe(0)
    else expect(Math.round(close.x + close.width)).toBe(1280)
    // in order from the edge: Close, Maximize, Minimize
    const order = rects.map((rect) => rect!.x)
    expect(rtl ? order[0]! > order[1]! && order[1]! > order[2]! : order[0]! < order[1]!).toBe(true)
    // every other control stays clear of them
    const tools = await box(page, '.shell-tools')
    if (rtl) expect(tools.x).toBeGreaterThanOrEqual(rects[0]!.x + 46)
    else expect(tools.x + tools.width).toBeLessThanOrEqual(rects[0]!.x)
    // Close turns the danger colour on hover, with the pointer cursor
    await page.locator('.window-close').hover()
    const look = await page.locator('.window-close').evaluate((element) => {
      const style = getComputedStyle(element)
      const probe = document.createElement('i')
      probe.style.color = 'var(--danger)'
      document.body.append(probe)
      const danger = getComputedStyle(probe).color
      probe.remove()
      return { background: style.backgroundColor, cursor: style.cursor, danger }
    })
    await expect
      .poll(() =>
        page
          .locator('.window-close')
          .evaluate((element) => getComputedStyle(element).backgroundColor),
      )
      .toBe(look.danger)
    expect(look.cursor).toBe('pointer')
    // keyboard: Tab reaches the buttons, Enter maximizes and the button reads Restore
    await page.locator('.window-control').nth(1).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.window-control').nth(1)).toHaveAttribute(
      'aria-label',
      (rtl ? arStrings : enStrings).restoreWindow,
    )
    expect(
      await page.evaluate(() => (window as unknown as { __windowCalls: string[] }).__windowCalls),
    ).toContain('window_toggle_maximize')
  }
})
