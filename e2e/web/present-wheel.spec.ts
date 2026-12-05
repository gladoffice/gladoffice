// SPDX-License-Identifier: Apache-2.0
// The mouse wheel pages a slide show like PowerPoint (docs/spec/editors/design-slide-tools.md,
// Slide show tools, Mouse wheel): wheel down is the next build or slide, wheel up the previous
// one, one step per gesture, in Present and in the presenter view.
import { expect, test, type Page } from '@playwright/test'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type { ElementAnimation } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  endShowFromPresenter,
  fallbackFileApis,
  openPresenterView,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

/** three slides, a click build on the first */
async function open(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = createDocument({ name: 'Wheel deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.motion = { policy: 'always' }
  const fade = { effect: 'fade', duration: 200, delay: 0, trigger: 'click', order: 1 }
  doc.pages = [
    {
      ...createPage(),
      elements: [
        createShape({ id: 'build', width: 600, height: 400, animation: fade as ElementAnimation }),
      ],
    },
    createPage(),
    createPage(),
  ]
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'slides')
}

/** the quiet the wheel needs between two gestures (wheel.ts: 250 ms) */
const quiet = (page: Page) => page.waitForTimeout(350)

test('the wheel steps through a build and to the next slide, and back', async ({ page }) => {
  const frame = await open(page)
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const counter = frame.locator('[role="toolbar"]').getByText(/\d+ \/ 3/)
  // the show's own copy (the slide rail and the canvas behind it have one too)
  const build = frame.locator('.present-mode [data-el-id="build"]')
  await expect(counter).toHaveText('1 / 3')
  await expect(build).toHaveClass(/artboard-anim-hidden/)
  await page.mouse.move(640, 360)

  // wheel down: the click build, then the next slide
  await page.mouse.wheel(0, 120)
  await expect(build).not.toHaveClass(/artboard-anim-hidden/)
  await expect(counter).toHaveText('1 / 3')
  await quiet(page)
  await page.mouse.wheel(0, 120)
  await expect(counter).toHaveText('2 / 3')

  // a fast spin is one gesture, so one step
  await quiet(page)
  await frame.locator('.present-mode').evaluate((el) => {
    for (let i = 0; i < 12; i++)
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }))
  })
  await expect(counter).toHaveText('3 / 3')
  // (a second step would be the end screen)
  await page.waitForTimeout(100)
  await expect(counter).toHaveText('3 / 3')
  await expect(frame.locator('[data-show-ended]')).toHaveCount(0)

  // wheel up goes back, a step at a time, and the first slide stays the first
  for (const want of ['2 / 3', '1 / 3', '1 / 3']) {
    await quiet(page)
    await page.mouse.wheel(0, -120)
    await expect(counter).toHaveText(want)
  }
  // back on the first slide the build is shown finished
  await expect(build).not.toHaveClass(/artboard-anim-hidden/)

  // Ctrl+wheel and a sideways wheel do not page
  await quiet(page)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, 120)
  await page.keyboard.up('Control')
  await page.mouse.wheel(120, 0)
  await page.waitForTimeout(100)
  await expect(counter).toHaveText('1 / 3')
})

test('the wheel pages the presenter view and the audience window', async ({ page, context }) => {
  const frame = await open(page)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  // the slides on the editor's page, the presenter view in the new window
  const slide = frame.locator('[data-audience-slide]')
  await expect(slide).toHaveAttribute('data-index', '0')
  await expect(popup.locator('[data-presenter]')).toBeVisible()
  await popup.mouse.move(200, 200)
  // the build, then the next slide
  await popup.mouse.wheel(0, 120)
  await expect(popup.locator('[data-presenter-slide] [data-el-id="build"]')).not.toHaveClass(
    /artboard-anim-hidden/,
  )
  await quiet(popup)
  await popup.mouse.wheel(0, 120)
  await expect(slide).toHaveAttribute('data-index', '1')
  // the wheel over the audience page steps the same show back
  await quiet(popup)
  await page.mouse.move(640, 360)
  await page.mouse.wheel(0, -120)
  await expect(slide).toHaveAttribute('data-index', '0')
  await endShowFromPresenter(popup)
  await expect.poll(() => popup.isClosed()).toBe(true)
})
