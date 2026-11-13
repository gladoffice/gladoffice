// SPDX-License-Identifier: Apache-2.0
// Keyboard shortcuts in a new video (docs/spec/video.md, 3): the first key pressed as soon
// as the editor shows, and after a click on the canvas, reaches the editor every time.
import { expect, test, type Browser, type FrameLocator, type Page } from '@playwright/test'

const RUNS = 20

/** a fresh page (cold start, as a first visit) on a new video, as soon as it shows */
async function newVideo(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await page.goto('/new/video')
  const frame = page.frameLocator('iframe[data-editor-kind="design"]')
  // the first moment the loading panel is gone and the empty scene ("Press T for text") is
  // on screen, as a user who waits for it sees it: the timeline is drawn by then (drawn
  // later, it held up the shell's focus hand-over and the key went to the shell)
  const shown = await page.waitForFunction(
    () => {
      const doc = document.querySelector<HTMLIFrameElement>('iframe[data-editor-kind="design"]')
        ?.contentDocument
      if (document.querySelector('.editor-panel:not([hidden]) .editor-loading')) return false
      if (!doc?.querySelector('.artboard-empty-title')) return false
      return { timeline: !!doc.querySelector('[data-video-timeline]') }
    },
    null,
    { polling: 10, timeout: 60_000 },
  )
  expect(await shown.jsonValue(), 'the timeline is drawn when the editor shows').toEqual({
    timeline: true,
  })
  return { context, page, frame }
}

/** T opens a text box ready to type; Escape leaves it with one time bar */
async function pressT(page: Page, frame: FrameLocator, run: number) {
  await page.keyboard.press('t')
  await expect(frame.locator('[contenteditable="true"]'), `run ${run}`).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-time-bar]'), `run ${run}`).toHaveCount(1)
}

test.describe('video shortcuts', () => {
  test.describe.configure({ timeout: RUNS * 60_000 })

  test('T as soon as the editor shows opens a text box', async ({ browser, baseURL }) => {
    for (let run = 1; run <= RUNS; run++) {
      const { context, page, frame } = await newVideo(browser, baseURL!)
      await pressT(page, frame, run)
      await context.close()
    }
  })

  test('T after a click on the canvas opens a text box', async ({ browser, baseURL }) => {
    for (let run = 1; run <= RUNS; run++) {
      const { context, page, frame } = await newVideo(browser, baseURL!)
      const box = (await frame.locator('.artboard-viewport').boundingBox())!
      await page.mouse.click(box.x + box.width / 2, box.y + 40)
      await pressT(page, frame, run)
      await context.close()
    }
  })
})
