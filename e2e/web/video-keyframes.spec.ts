// SPDX-License-Identifier: Apache-2.0
// The keyframe lane on the video timeline (docs/spec/video.md, 3, Keyframe lane): every
// add, drag, field change and delete is one undo step, and the diamonds are one tab stop
// a row, moved and opened with the keyboard.
import { expect, test, type FrameLocator, type Locator, type Page } from '@playwright/test'
import { createDocument, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'

test.skip(!featureVideo, featureVideoOff)

/** a 5 s video: a box with a Custom motion step from 1 s to 2 s, keyframes at both ends */
function video(): ArtboardDocument {
  const doc = createDocument({ name: 'Keyframes', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = doc.pages[0]!
  scene.advanceAfter = 5000
  scene.elements = [
    createShape({
      id: 'box',
      x: 200,
      y: 200,
      width: 400,
      height: 400,
      fill: '#cc6633',
      animations: [
        {
          effect: 'keyframes',
          trigger: 'auto',
          order: 0,
          delay: 0,
          at: 1000,
          duration: 1000,
          params: {
            kf: JSON.stringify([
              { offset: 0, x: 0 },
              { offset: 1, x: 300 },
            ]),
          },
        },
      ],
    }),
  ]
  return doc
}

async function open(page: Page): Promise<FrameLocator> {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(
    page,
    'Keyframes.glad',
    Buffer.from(JSON.stringify(video())),
    'application/vnd.gladoffice+json',
  )
  const frame = await editor(page, 'design')
  await expect(frame.locator('[data-video-timeline]')).toBeVisible()
  return frame
}

const labels = (diamonds: Locator) =>
  diamonds.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')))

async function undo(page: Page) {
  await page.keyboard.press('ControlOrMeta+z')
}

test.describe('video keyframe lane', () => {
  test('each keyframe edit is one undo step', async ({ page }) => {
    const frame = await open(page)
    const diamonds = frame.locator('[data-kf-row="box"]')
    await expect(diamonds).toHaveCount(2)
    const start = ['Keyframe at 0:01.0', 'Keyframe at 0:02.0']
    expect(await labels(diamonds)).toEqual(start)

    // add (the playhead is at the start: the step grows back to it)
    await frame.locator('[data-time-bar="box"]').click({ position: { x: 20, y: 12 } })
    await frame.locator('[data-add-keyframe="box"]').click()
    await expect(diamonds).toHaveCount(3)
    await undo(page)
    await expect(diamonds).toHaveCount(2)
    expect(await labels(diamonds)).toEqual(start)

    // drag the last one 60 px to the right, in a few moves: one step
    const last = diamonds.nth(1)
    const b = (await last.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    for (let i = 1; i <= 5; i++) await page.mouse.move(b.x + b.width / 2 + i * 12, b.y + 8)
    await page.mouse.up()
    await expect(diamonds.nth(1)).not.toHaveAttribute('aria-label', 'Keyframe at 0:02.0')
    await undo(page)
    await expect.poll(() => labels(diamonds)).toEqual(start)

    // a field change in the popover, committed with Enter: one step
    await diamonds.nth(0).click()
    const popover = frame.locator('[data-keyframe-popover]')
    await expect(popover).toBeVisible()
    const x = popover.locator('[data-kf-field="x"]')
    await expect(x).toHaveValue('0')
    await x.fill('40')
    await x.press('Enter')
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await diamonds.nth(0).click()
    await expect(popover.locator('[data-kf-field="x"]')).toHaveValue('40')
    await page.keyboard.press('Escape')
    await undo(page)
    await diamonds.nth(0).click()
    await expect(popover.locator('[data-kf-field="x"]')).toHaveValue('0')
    await page.keyboard.press('Escape')

    // delete: one step
    await diamonds.nth(0).focus()
    await page.keyboard.press('Delete')
    await expect(diamonds).toHaveCount(1)
    // the element itself stays
    await expect(frame.locator('[data-time-bar="box"]')).toHaveCount(1)
    await undo(page)
    await expect(diamonds).toHaveCount(2)
    expect(await labels(diamonds)).toEqual(start)
  })

  test('the diamonds are reachable and movable with the keyboard', async ({ page }) => {
    const frame = await open(page)
    const diamonds = frame.locator('[data-kf-row="box"]')
    await expect(diamonds).toHaveCount(2)
    // the row's diamonds are one tab stop after its bar
    await frame.locator('[data-time-bar="box"]').focus()
    const focused = () =>
      frame.locator(':focus').evaluate((el) => el.getAttribute('data-keyframe') ?? el.tagName)
    let reached = false
    for (let i = 0; i < 4 && !reached; i++) {
      await page.keyboard.press('Tab')
      reached = (await frame.locator('[data-kf-row="box"]:focus').count()) === 1
    }
    expect(reached).toBe(true)
    await expect(diamonds.nth(0)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(diamonds.nth(1)).not.toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(diamonds.nth(0)).toBeFocused()

    // Alt+Right goes to the next; Right moves it 100 ms, Shift+Left 1 s
    await page.keyboard.press('Alt+ArrowRight')
    await expect(diamonds.nth(1)).toBeFocused()
    await expect(diamonds.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('ArrowRight')
    await expect(diamonds.nth(1)).toHaveAttribute('aria-label', 'Keyframe at 0:02.1')
    await page.keyboard.press('Shift+ArrowLeft')
    await expect(diamonds.nth(1)).toHaveAttribute('aria-label', 'Keyframe at 0:01.1')
    await expect(diamonds.nth(1)).toBeFocused()

    // Enter opens the popover, Esc closes it and the diamond has the focus again
    await page.keyboard.press('Enter')
    const popover = frame.locator('[data-keyframe-popover]')
    await expect(popover).toBeVisible()
    await expect(popover.locator('[data-kf-field="time"]')).toHaveValue('0:01.1')
    await page.keyboard.press('Escape')
    await expect(popover).toHaveCount(0)
    await expect(diamonds.nth(1)).toBeFocused()
    expect(await focused()).toBe('box:0:1')

    // Delete removes it
    await page.keyboard.press('Delete')
    await expect(diamonds).toHaveCount(1)
  })
})
