// SPDX-License-Identifier: Apache-2.0
// The Slides view (docs/spec/editors.md, The canvas stays where it is): a deck opens and
// comes back after a reload fitted width & height and centred, at any window size and with
// a slow layout; the fit keeps a tight margin along its limiting axis; another slide keeps
// the deck's zoom or fit.
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'

/** room kept around the page by a fit (FIT_MARGIN), a third of it along the limiting axis */
const MARGIN = 56
const TIGHT = 19
/** a new deck's slide */
const SLIDE = { width: 1920, height: 1080 }

/** the saved session: how many tabs, and the active one */
async function savedSession(page: Page): Promise<{ tabs: number; active?: string }> {
  return page.evaluate(
    () =>
      new Promise<{ tabs: number; active?: string }>((resolve, reject) => {
        const open = indexedDB.open('gladoffice-browser-v1')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const db = open.result
          const read = db.transaction('settings').objectStore('settings').get('shell.session')
          read.onerror = () => {
            db.close()
            reject(read.error)
          }
          read.onsuccess = () => {
            db.close()
            const value = read.result?.value
            resolve({ tabs: value?.tabs?.length ?? 0, active: value?.active })
          }
        }
      }),
  )
}
const savedTabs = async (page: Page) => (await savedSession(page)).tabs
const savedActive = async (page: Page) => (await savedSession(page)).active

async function gaps(frame: FrameLocator) {
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  const sheet = (await frame
    .locator('.artboard-viewport [data-artboard-page]:not([data-page-thumb] *)')
    .first()
    .boundingBox())!
  const left = sheet.x - view.x
  const right = view.x + view.width - (sheet.x + sheet.width)
  const top = sheet.y - view.y
  const bottom = view.y + view.height - (sheet.y + sheet.height)
  return { left, right, top, bottom, width: sheet.width, view }
}

/** how far the sheet is from fitted width & height and centred, in px (0 is exact) */
async function offFit(frame: FrameLocator): Promise<number> {
  const { left, right, top, bottom, width, view } = await gaps(frame)
  // Fit width & height: the tight margin along the axis that limits the slide, the full one
  // across it; of the two ways round, the larger slide (editorStore fitAllZoom)
  const fit = (across: number, down: number) =>
    Math.min((view.width - across * 2) / SLIDE.width, (view.height - down * 2) / SLIDE.height)
  const zoom = Math.max(fit(MARGIN, TIGHT), fit(TIGHT, MARGIN))
  // centred both ways, at the fitted size
  return Math.max(
    Math.abs(left - right),
    Math.abs(top - bottom),
    Math.abs(width - SLIDE.width * zoom),
  )
}

for (const size of [
  { width: 1400, height: 900 },
  { width: 1000, height: 700 },
]) {
  test(`Slides: a reloaded deck is fitted and centred at ${size.width}×${size.height}`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await fallbackFileApis(page)
    await page.goto('/')
    await page.getByRole('link', { name: 'New presentation', exact: true }).click()
    const frame = await editor(page, 'slides')
    await expect.poll(() => offFit(frame)).toBeLessThanOrEqual(2)
    const name = (await page.locator('.tab[aria-selected="true"]').innerText()).trim()
    await expect.poll(() => savedTabs(page)).toBeGreaterThan(0)

    // another window size, and a slow layout while the deck comes back as the open tab
    await page.setViewportSize(size)
    // the slow layout needs Chromium's DevTools protocol; other browsers reload at full speed
    const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    await page.reload()
    // at a sixth of the speed the shell and the editor take longer than an expect's 30 s to
    // come back (on a busy machine about 26 s until the panel's frame exists); what is
    // tested is where the deck lands, not how fast, so they get the time a slow CPU needs
    const active = page.locator('.editor-panel:not([hidden])')
    await expect(active.locator('iframe[data-editor-kind="slides"]')).toBeVisible({
      timeout: 120_000,
    })
    await expect(active.locator('.editor-loading')).toHaveCount(0, { timeout: 120_000 })
    let restored = await editor(page, 'slides')
    await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await expect.poll(() => offFit(restored), { timeout: 15_000 }).toBeLessThanOrEqual(2)

    // the deck comes back behind Home: its editor mounts hidden, with no size, and fits
    // when its tab is shown (it used to show at 100 %, half a canvas to the right)
    await page.goto('/#/home')
    await expect.poll(() => savedActive(page)).toBe('home')
    await page.reload()
    await expect(page.getByRole('link', { name: 'New presentation', exact: true })).toBeVisible()
    await page.locator('.tab', { hasText: name }).click()
    restored = await editor(page, 'slides')
    await expect.poll(() => offFit(restored), { timeout: 15_000 }).toBeLessThanOrEqual(2)
    // and it stays there once everything has settled
    await page.waitForTimeout(1500)
    expect(await offFit(restored)).toBeLessThanOrEqual(2)
  })
}

test('Slides: another slide keeps the deck zoom, and a fit stays a fit', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: 'New presentation', exact: true }).click()
  const frame = await editor(page, 'slides')
  const pages = frame.getByRole('button', { name: /^Page 1 \// })
  if ((await pages.getAttribute('aria-pressed')) === 'false') await pages.click()
  await frame.locator('[data-add-slide]').click()
  const thumbs = frame.locator('[data-slide-rail] [data-page-thumb]')
  await expect(thumbs).toHaveCount(2)
  // fitted: the margin is measured, tight above and below in this wide canvas
  await expect.poll(() => offFit(frame)).toBeLessThanOrEqual(2)
  const g = await gaps(frame)
  expect(Math.abs(g.top - TIGHT)).toBeLessThanOrEqual(2)
  expect(g.left).toBeGreaterThanOrEqual(MARGIN - 2)
  const fittedWidth = g.width
  await thumbs.first().click()
  await expect.poll(() => offFit(frame)).toBeLessThanOrEqual(2)
  expect(Math.abs((await gaps(frame)).width - fittedWidth)).toBeLessThanOrEqual(1)

  // a zoom stays across slides, and the next slide is centred
  const zoom = frame.locator('[data-zoom-group]').getByRole('slider', { name: 'Zoom' })
  await zoom.focus()
  await page.keyboard.press('ArrowLeft')
  const level = await zoom.getAttribute('aria-valuenow')
  await thumbs.nth(1).click()
  await expect(zoom).toHaveAttribute('aria-valuenow', level!)
  await expect
    .poll(async () => {
      const { left, right, top, bottom } = await gaps(frame)
      return Math.max(Math.abs(left - right), Math.abs(top - bottom))
    })
    .toBeLessThanOrEqual(2)
  // zoomed in past the canvas: the next slide shows from its top left, at that zoom
  await zoom.focus()
  await page.keyboard.press('End')
  await thumbs.first().click()
  await expect(zoom).toHaveAttribute('aria-valuenow', '500')
  const big = await gaps(frame)
  expect(Math.abs(big.left - MARGIN)).toBeLessThanOrEqual(2)
  expect(Math.abs(big.top - MARGIN)).toBeLessThanOrEqual(2)
})
