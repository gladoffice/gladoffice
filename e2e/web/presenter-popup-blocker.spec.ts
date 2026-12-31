// SPDX-License-Identifier: Apache-2.0
// Presenter view with the browser's pop-up blocker on, as real browsers run
// (docs/spec/editors/presentation.md, Presenter view): Playwright turns the blocker off by
// default (Chromium's --disable-popup-blocking, Firefox's dom.disable_open_during_load), and
// with it off one gesture seems to buy both full screen and a pop-up. Here it is on: the
// click opens the presenter window, and the next click on the page puts the slides full screen.
import { expect, test, type Page } from '@playwright/test'
import { createDocument, createPage } from '../../packages/artboard/src/utils/factory'
import {
  dropFile,
  editor,
  endShowFromPresenter,
  fallbackFileApis,
  openPresenterView,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.use({
  // the new headless Chromium, which has full screen (the headless shell has none)
  channel: [
    async ({ browserName }, use) => use(browserName === 'chromium' ? 'chromium' : undefined),
    { scope: 'worker' },
  ],
  launchOptions: [
    async ({ browserName }, use) =>
      use(
        browserName === 'firefox'
          ? { firefoxUserPrefs: { 'dom.disable_open_during_load': true } }
          : {
              ignoreDefaultArgs: ['--disable-popup-blocking'],
              executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
            },
      ),
    { scope: 'worker' },
  ],
})

test.beforeEach(({ browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit has no pop-up blocker switch in Playwright')
})

async function open(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = createDocument({ name: 'Blocker deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = [0, 1, 2].map((i) => ({ ...createPage(), notes: `Notes ${i + 1}` }))
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'slides')
}

/** the editor frame's own document is full screen */
const fullScreen = (page: Page) => page.evaluate(() => !!document.fullscreenElement)

test('with the pop-up blocker on the presenter window opens and the next click puts the slides full screen', async ({
  page,
  context,
}) => {
  const frame = await open(page)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  await expect(popup.locator('[data-presenter]')).toContainText('Notes 1')
  // the show runs in the window with the prompt, not full screen yet
  const slide = frame.locator('[data-audience-slide]')
  await expect(slide).toBeVisible()
  await expect(frame.locator('[data-open-presenter]')).toHaveCount(0)
  await expect(frame.locator('[data-fullscreen-hint]')).toHaveText(
    'Click or press F for full screen',
  )
  expect(await fullScreen(page)).toBe(false)
  // the next click on the page: full screen
  await slide.click()
  await expect.poll(() => fullScreen(page)).toBe(true)
  await expect(frame.locator('[data-fullscreen-hint]')).toHaveCount(0)
  // the presenter window drives the show
  await popup.locator('[data-presenter]').press('ArrowRight')
  await expect(slide).toHaveAttribute('data-index', '1')
  await endShowFromPresenter(popup)
  await expect.poll(() => popup.isClosed()).toBe(true)
  await expect.poll(() => fullScreen(page)).toBe(false)
})

test('Alt+F5 from Present with the pop-up blocker on opens the presenter window', async ({
  page,
  context,
}) => {
  const frame = await open(page)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  await expect(frame.locator('.present-mode')).toBeVisible()
  await expect.poll(() => fullScreen(page)).toBe(true)
  const opened = context.waitForEvent('page')
  await page.keyboard.press('Alt+F5')
  const popup = await opened
  await expect(popup.locator('[data-presenter]')).toBeVisible()
  await expect(frame.locator('[data-audience-slide]')).toBeVisible()
  await expect(frame.locator('[data-open-presenter]')).toHaveCount(0)
  // Chromium keeps the page full screen as the pop-up opens; Firefox leaves it, and the
  // show goes on in the window either way
  await endShowFromPresenter(popup)
  await expect.poll(() => popup.isClosed()).toBe(true)
  await expect(frame.locator('[data-audience-slide]')).toHaveCount(0)
})
