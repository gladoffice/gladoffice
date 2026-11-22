// SPDX-License-Identifier: Apache-2.0
// The status bar zoom group (docs/spec/editors.md, Status bar zoom group): Fit width, Fit
// page, the slider and the percentage in Design, Slides (rail collapsed, Slide Master view)
// and Website & App (at a preview width).
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { editor, fallbackFileApis, homeCardName } from './helpers'

test.use({ viewport: { width: 1400, height: 900 } })

const WEBSITE = 'website-hien-hue-slow-walks-g12676'
/** room kept around the page by a fit (FIT_MARGIN) */
const MARGIN = 56
const TIGHT = 19
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

async function boxes(frame: FrameLocator) {
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  const sheet = (await frame
    .locator('.artboard-viewport [data-artboard-page]:not([data-page-thumb] *)')
    .first()
    .boundingBox())!
  return { view, sheet }
}

const group = (frame: FrameLocator) => frame.locator('[data-zoom-group]')

async function fitsWidth(frame: FrameLocator) {
  await group(frame).getByRole('button', { name: 'Fit width', exact: true }).click()
  await expect
    .poll(async () => {
      const { view, sheet } = await boxes(frame)
      return Math.round(Math.abs(sheet.width - (view.width - MARGIN * 2)))
    })
    .toBeLessThanOrEqual(2)
  const { view, sheet } = await boxes(frame)
  expect(Math.abs(sheet.y - (view.y + MARGIN))).toBeLessThanOrEqual(2)
  expect(Math.abs(sheet.x - (view.x + MARGIN))).toBeLessThanOrEqual(2)
}

async function fitsPage(frame: FrameLocator) {
  await group(frame).getByRole('button', { name: 'Fit width & height', exact: true }).click()
  await expect
    .poll(async () => {
      const { view, sheet } = await boxes(frame)
      // the axis that limits the fit keeps a third of the margin (FIT_TIGHT_MARGIN)
      const inside =
        sheet.x >= view.x + TIGHT - 2 &&
        sheet.y >= view.y + TIGHT - 2 &&
        sheet.x + sheet.width <= view.x + view.width - TIGHT + 2 &&
        sheet.y + sheet.height <= view.y + view.height - TIGHT + 2
      return inside
    })
    .toBe(true)
}

async function open(page: Page, link: string, kind: 'design' | 'slides') {
  await fallbackFileApis(page)
  await page.goto('/')
  await page.getByRole('link', { name: homeCardName(link) }).click()
  return editor(page, kind)
}

test('Design: the status bar fits width and page and the slider zooms', async ({ page }) => {
  const frame = await open(page, 'New Design', 'design')
  await fitsWidth(frame)
  await fitsPage(frame)

  const slider = group(frame).getByRole('slider', { name: 'Zoom' })
  await slider.focus()
  await page.keyboard.press('End')
  await expect(slider).toHaveAttribute('aria-valuenow', '500')
  await page.keyboard.press('Home')
  await expect(slider).toHaveAttribute('aria-valuenow', '10')
  await expect(slider).toHaveAttribute('aria-valuetext', '10%')
  // a click on the centre tick is 100 %
  const s = (await slider.boundingBox())!
  await page.mouse.click(s.x + s.width / 2, s.y + s.height / 2)
  await expect(slider).toHaveAttribute('aria-valuenow', '100')

  // the percentage is typed in place
  await group(frame).getByRole('button', { name: 'Zoom level' }).click()
  const field = group(frame).getByRole('textbox', { name: 'Zoom level' })
  await expect(field).toBeFocused()
  await page.keyboard.type('200')
  await page.keyboard.press('Enter')
  await expect(slider).toHaveAttribute('aria-valuenow', '200')
  await expect(group(frame).getByRole('button', { name: 'Zoom level' })).toHaveText('200%')
  // Ctrl/⌘+Alt+1 is 100 %
  await frame.locator('.artboard-viewport').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press(`${MOD}+Alt+Digit1`)
  await expect(slider).toHaveAttribute('aria-valuenow', '100')

  // the keyboard shortcut still fits the page
  await frame.locator('.artboard-viewport').click({ position: { x: 10, y: 10 } })
  await page.keyboard.press(`${MOD}+0`)
  await expect.poll(async () => Number(await slider.getAttribute('aria-valuenow'))).not.toBe(100)
})

test('Slides: the fits work with the rail collapsed and in Slide Master view', async ({ page }) => {
  const frame = await open(page, 'New presentation', 'slides')
  // the rail collapsed (a short window starts with it collapsed)
  const pages = frame.getByRole('button', { name: /^Page 1 \// })
  if ((await pages.getAttribute('aria-pressed')) === 'true') await pages.click()
  await expect(pages).toHaveAttribute('aria-pressed', 'false')
  await fitsWidth(frame)
  await fitsPage(frame)
  await frame.locator('[data-slide-master-toggle]').click()
  await fitsWidth(frame)
  await fitsPage(frame)
  // Present in the status bar starts the show
  await group(frame).getByRole('button', { name: 'Present', exact: true }).click()
  await expect(frame.locator('[data-show-ink]')).toBeVisible()
})

test('Website: the fits use the preview width', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto(`/new?template=${WEBSITE}`)
  const frame = await editor(page, 'design')
  await expect(frame.locator('.artboard-page-shell [data-el-id]').first()).toBeVisible()
  await fitsWidth(frame)
  await frame.locator('[data-width-switch] [data-width="tablet"]').click()
  await expect(frame.locator('[data-preview-width]')).toHaveText('768')
  await group(frame).getByRole('button', { name: 'Zoom in', exact: true }).click()
  await fitsWidth(frame)
  // Fit width & height fits the tablet's 768 × 1024 frame (the page scrolls inside it)
  await group(frame).getByRole('button', { name: 'Zoom in', exact: true }).click()
  await group(frame).getByRole('button', { name: 'Fit width & height', exact: true }).click()
  await expect
    .poll(async () => {
      const { view, sheet } = await boxes(frame)
      // the tight margin along the axis that limits the fit, the full one across it
      const fit = (across: number, down: number) =>
        Math.min((view.width - across * 2) / 768, (view.height - down * 2) / 1024)
      const z = Math.max(fit(MARGIN, TIGHT), fit(TIGHT, MARGIN))
      return Math.round(Math.abs(sheet.width - 768 * z))
    })
    .toBeLessThanOrEqual(2)
})
