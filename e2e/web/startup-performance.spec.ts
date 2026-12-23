// SPDX-License-Identifier: Apache-2.0
import { expect, test } from '@playwright/test'
import { editor, fallbackFileApis } from './helpers'
import { en as enStrings } from '../../apps/web/src/i18n/en'

test('an editor first open leaves the Home template strip unloaded until Home is opened', async ({
  page,
}) => {
  test.slow()
  await fallbackFileApis(page)
  await page.goto('/#/new/sheet')
  const frame = await editor(page, 'sheets')
  await expect(frame.locator('#univer-container canvas').first()).toBeVisible()
  await expect(page.locator('.editor-loading')).toHaveCount(0)
  expect(await page.locator('#home-panel .templates-section').count()).toBe(0)
  await page.getByRole('button', { name: 'GladOffice home' }).click()
  const card = page.getByTestId('template-card').first()
  await expect(card).toBeVisible()
  await card.click()
  await expect(page.locator('.template-preview-stage [data-el-id]').first()).toBeVisible()
  await page.getByRole('button', { name: 'Use this template', exact: true }).click()
  const design = await editor(page, 'design')
  await expect(design.locator('.artboard-page-shell [data-el-id]').first()).toBeVisible()
})

test('an unknown new-document link returns to Home with working templates', async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/#/new/missing-editor')
  await expect(page).toHaveURL(/#\/home$/)
  const card = page.getByTestId('template-card').first()
  await expect(card).toBeVisible()
  await card.click()
  await expect(page.locator('.template-preview-stage [data-el-id]').first()).toBeVisible()
})

test('a new PDF paints its page without first painting the welcome screen', async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => {
    const seen = window as unknown as { welcomeSeen: boolean; stageWidths: number[] }
    seen.welcomeSeen = false
    seen.stageWidths = []
    const watched = new WeakSet<Document>()
    const watch = () => {
      if (watched.has(document)) return
      watched.add(document)
      const measure = () => {
        const stage = document.querySelector('main > div.stage-slot')
        if (stage) seen.stageWidths.push(Math.round(stage.getBoundingClientRect().width))
        requestAnimationFrame(measure)
      }
      requestAnimationFrame(measure)
      new MutationObserver(() => {
        seen.welcomeSeen ||= document.querySelector('[data-testid="welcome"]') !== null
      }).observe(document, { childList: true, subtree: true })
    }
    watch()
    // Firefox keeps an iframe's initial about:blank window for the editor document and
    // runs this script only for the first one: watch the document that replaces it too.
    window.addEventListener('DOMContentLoaded', watch, true)
  })
  await page.goto('/#/new/pdf')
  const frame = await editor(page, 'pdf')
  await expect(frame.getByTestId('page-0').locator('canvas').first()).toBeVisible()
  expect(
    await frame
      .locator('body')
      .evaluate(() => (window as unknown as { welcomeSeen: boolean }).welcomeSeen),
  ).toBe(false)
  const widths = await frame
    .locator('body')
    .evaluate(() => (window as unknown as { stageWidths: number[] }).stageWidths)
  expect(widths.length).toBeGreaterThan(0)
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1)
})

// docs/spec/music/editor.md, Zoom and system spacing › Nothing moves while it opens: the
// batch37 Lighthouse check found 0.162 CLS on a phone, from the page drawn at 100 % before
// the fit and the status bar growing when the zoom group arrived
test('a new song on a phone opens without layout shifts', async ({ page }) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 412, height: 823 })
  await page.addInitScript(() => {
    const shifts: number[] = ((window as unknown as { musicShifts: number[] }).musicShifts = [])
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        value: number
        sources: { node?: Node | null }[]
      }[])
        if (entry.sources.some((source) => source.node?.parentElement?.closest('.editor-page')))
          shifts.push(entry.value)
    }).observe({ type: 'layout-shift', buffered: true })
  })
  await page.goto('/#/new/music')
  // as long as editor() waits (helpers.ts); editor() itself closes the new song's card, which
  // this test must leave alone
  await expect(page.locator('.music-system-svg svg').first()).toBeVisible({ timeout: 120_000 })
  await expect(page.locator('.music-status [data-zoom-group]')).toBeVisible()
  // a frame after the last change, so its shifts are reported
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  const shifts = await page.evaluate(
    () => (window as unknown as { musicShifts: number[] }).musicShifts,
  )
  expect(shifts.reduce((sum, value) => sum + value, 0)).toBeLessThan(0.005)
})

test.describe('Home heading in the HTML', () => {
  // the app's script stays refused for as long as the test refuses it
  test.use({ serviceWorkers: 'block', locale: 'en-US' })

  test("on a phone Home's heading paints from the HTML before the app's script, where the app draws it", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 412, height: 823 })
    const scripts = /\.js(\?|$)/
    await page.route(scripts, (route) => route.abort())
    await page.goto('/')
    const heading = page.locator('h1')
    await expect(heading).toHaveText(enStrings.slogan)
    const fromHtml = await heading.boundingBox()
    // the app in a page of its own: in Playwright's WebKit the page whose module preloads the
    // route refused never requests them again, so a reload or a new load there never starts
    // the app (release suite, 2026-12-21)
    const app = await page.context().newPage()
    await app.setViewportSize({ width: 412, height: 823 })
    await app.goto('/')
    await expect(app.locator('#home-panel h1')).toHaveText(enStrings.slogan)
    await expect(app.locator('.first-paint')).toHaveCount(0)
    // once Home has measured its scrollbar's room (--home-scrollbar), which a phone's overlay
    // scrollbar does not take
    await expect.poll(() => app.locator('#home-panel h1').boundingBox()).toEqual(fromHtml)
    // in another language the HTML's English heading never shows
    await app.evaluate(() => localStorage.setItem('gladoffice.ui.language', 'de'))
    await page.goto('/')
    await expect(page.locator('.first-paint h1')).toBeHidden()
  })
})

test('Home draws visible previews and loads the last card when scrolled into view', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const first = page.getByTestId('template-card').first()
  const last = page.getByTestId('template-card').last()
  await first.scrollIntoViewIfNeeded()
  await expect(first.locator('[data-el-id]').first()).toBeVisible()
  expect(await last.locator('[data-el-id]').count()).toBe(0)
  await last.scrollIntoViewIfNeeded()
  await expect(last.locator('[data-el-id]').first()).toBeVisible()
  await last.click()
  await expect(page.locator('.template-preview-stage [data-el-id]').first()).toBeVisible()
})

// docs/spec/auto-layout.md, Canvas rendering: a relayout that changes nothing keeps the
// document. This template's nav texts measure below their boxes' minimum heights and its
// page backdrop stretches over a page whose hugged height is not whole pixels; each measured
// height used to redraw the canvas, which measured again, so the editor never answered.
test('a website template whose texts sit below their minimum heights opens and settles', async ({
  page,
}) => {
  await fallbackFileApis(page)
  await page.goto('/#/templates/website-jakarta-play-courtyard-g8634')
  const use = page.locator('.template-preview').getByRole('button', { name: 'Use this template' })
  await expect(use).toBeEnabled({ timeout: 30_000 })
  await use.click()
  const design = await editor(page, 'design')
  const canvas = design.locator('.artboard-page-shell').first()
  await expect(canvas.locator('[data-el-id]').first()).toBeVisible()
  // the editor's frame answers, and once settled leaves the canvas alone: a measuring loop
  // redraws it again and again (counted, not timed: docs/testing/e2e.md, Timing in tests)
  const frame = (await page.locator('iframe[data-editor-kind="design"]').last().elementHandle())!
  const inside = (await frame.contentFrame())!
  const answers = () => inside.evaluate(() => new Promise((done) => requestAnimationFrame(done)))
  await answers()
  const redraws = () =>
    canvas.evaluate(
      (shell) =>
        new Promise<number>((done) => {
          let changes = 0
          const watch = new MutationObserver((records) => (changes += records.length))
          watch.observe(shell, { childList: true, subtree: true, attributes: true })
          setTimeout(() => {
            watch.disconnect()
            done(changes)
          }, 2_000)
        }),
    )
  await expect.poll(redraws, { timeout: 60_000 }).toBe(0)
  await answers()
})
