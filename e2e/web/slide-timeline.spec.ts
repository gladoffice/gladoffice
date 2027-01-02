// SPDX-License-Identifier: Apache-2.0
// A slide that plays on a clock and waits at its pause points
// (docs/spec/editors/design-animation.md, Animated presentations).
import { expect, test, type Locator } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  endShowFromPresenter,
  fallbackFileApis,
  openPresenterView,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const box = { y: 200, width: 500, height: 300, fill: '#336699' }
const fade = (extra: Partial<ElementAnimation>): ElementAnimation => ({
  effect: 'fade',
  duration: 200,
  delay: 0,
  trigger: 'auto',
  order: 0,
  ...extra,
})

/** two shapes, the second after a pause point, then a slide without a timeline */
function deck(timed = true): ArtboardDocument {
  const doc = createDocument({ name: 'Clock', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.motion = { policy: 'always' }
  const second = timed ? fade({ at: 1000 }) : fade({ trigger: 'click', order: 1 })
  doc.pages = [
    {
      ...createPage(),
      ...(timed
        ? {
            timeline: {
              length: 2000,
              segments: [
                { start: 0, notes: 'Say hello' },
                { start: 1000, notes: 'Name the second' },
              ],
            },
          }
        : {}),
      elements: [
        createShape({
          id: 'first',
          x: 100,
          ...box,
          animation: fade({ at: timed ? 100 : undefined }),
        }),
        createShape({ id: 'second', x: 800, ...box, animation: second }),
      ],
    },
    { ...createPage(), elements: [createShape({ id: 'last', x: 100, ...box })] },
  ]
  return doc
}

/**
 * Its fade has ended, or not begun: WebKit on macOS holds a fade that is paused as it starts
 * some microseconds in (opacity 0.000109), which nobody sees
 */
const seen = (at: Locator, share: 0 | 1) =>
  expect
    .poll(() => at.evaluate((element) => Number(getComputedStyle(element).opacity)))
    .toBeCloseTo(share, 2)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

test('a pause point stops the show until a click, and Back returns to it', async ({ page }) => {
  await dropFile(page, 'Clock.glad', gladBytes(deck()), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const at = (id: string) => frame.locator(`.artboard-tr [data-el-id="${id}"]`)
  const counter = frame.locator('.present-mode .page-count')
  await expect(counter).toHaveText('1 / 2')
  await seen(at('first'), 1)
  await seen(at('second'), 0)
  // once to the pause point if it still plays, then past it
  await expect(async () => {
    await page.keyboard.press('ArrowRight')
    await expect(at('second')).toHaveCSS('opacity', '1', { timeout: 1500 })
  }).toPass()
  await expect(counter).toHaveText('1 / 2')
  await page.keyboard.press('ArrowLeft')
  await seen(at('second'), 0)
  await seen(at('first'), 1)
  await expect(counter).toHaveText('1 / 2')
})

test('an exported web page waits at a pause point, and Back returns to it', async ({
  page,
  context,
}, testInfo) => {
  await dropFile(page, 'Clock.glad', gladBytes(deck()), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as HTML').click()
  await dialog.getByRole('button', { name: 'Single HTML file' }).click()
  const saved = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const path = testInfo.outputPath('clock.html')
  await (await saved).saveAs(path)
  const show = await context.newPage()
  await show.goto(pathToFileURL(path).href)
  const at = (id: string) => show.locator(`.is-current [data-el-id="${id}"]`)
  await expect(at('first')).toBeVisible()
  await expect(at('second')).toBeHidden()
  // once to the pause point if it still plays, then past it
  await expect(async () => {
    await show.mouse.click(1000, 300)
    await expect(at('second')).toBeVisible({ timeout: 500 })
  }).toPass()
  await show.keyboard.press('ArrowLeft')
  await expect(at('second')).toBeHidden()
  await expect(at('first')).toBeVisible()
  await expect(at('last')).toHaveCount(0)
})

test('presenter view follows the segments in both windows and in the notes', async ({
  page,
  context,
}) => {
  await dropFile(page, 'Clock.glad', gladBytes(deck()), GLAD_MIME)
  const frame = await editor(page, 'slides')
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const mine = popup.locator('[data-presenter-slide] [data-el-id="second"]')
  const theirs = frame.locator('[data-audience-slide] [data-el-id="second"]')
  const notes = popup.locator('[data-segment-notes]')
  await expect(notes).toHaveCount(2)
  await expect(notes.nth(0)).toHaveClass(/playing/)
  await seen(theirs, 0)
  const presenter = popup.locator('[data-presenter]')
  await expect(async () => {
    await presenter.press('ArrowRight')
    await expect(notes.nth(1)).toHaveClass(/playing/, { timeout: 500 })
  }).toPass()
  await seen(mine, 1)
  await seen(theirs, 1)
  await presenter.press('ArrowLeft')
  await expect(notes.nth(0)).toHaveClass(/playing/)
  await seen(mine, 0)
  await seen(theirs, 0)
  await endShowFromPresenter(popup)
})

test('the Timeline toggle turns clicks into pause points, which are added and removed', async ({
  page,
}) => {
  await dropFile(page, 'Clicks.glad', gladBytes(deck(false)), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await frame.getByRole('button', { name: 'Animate', exact: true }).first().click()
  const toggle = frame.locator('[data-slide-timeline]')
  await expect(frame.locator('[data-video-timeline]')).toHaveCount(0)
  await toggle.check()
  const panel = frame.locator('[data-video-timeline]')
  const pauses = panel.locator('[data-pause-point]')
  await expect(pauses).toHaveCount(1)
  await expect(frame.locator('[data-notes-pane] [data-segment-notes]')).toHaveCount(2)
  // at the pause point the button takes it away, and adds it again
  await pauses.first().press('Enter')
  const button = panel.locator('[data-pause-toggle]')
  await button.click()
  await expect(pauses).toHaveCount(0)
  await button.click()
  await expect(pauses).toHaveCount(1)
  await toggle.uncheck()
  await expect(panel).toHaveCount(0)
})
