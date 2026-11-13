// SPDX-License-Identifier: Apache-2.0
// Presenter view plays the show (docs/spec/editors.md, Presenter view): the presenter's
// slide plays each build with the audience window, the sounds play once, and the
// next-slide preview stays still. Audio is counted, not heard: AudioBufferSourceNode.start
// is wrapped in each window.
import { expect, test, type Page } from '@playwright/test'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis } from './helpers'

const fx = (trigger: 'auto' | 'click', extra: Partial<ElementAnimation> = {}) =>
  ({ effect: 'fade', duration: 600, delay: 0, trigger, order: 1, ...extra }) as ElementAnimation

/** a click build that pops, then a slide that comes in with a coin and rises slowly */
function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Presenter deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.motion = { policy: 'always' }
  doc.pages = [
    {
      ...createPage(),
      elements: [
        createShape({
          id: 'build',
          x: 200,
          y: 200,
          width: 600,
          height: 400,
          fill: '#336699',
          animation: fx('click', { sound: 'pop' }),
        }),
      ],
    },
    {
      ...createPage(),
      transitionSound: 'coin',
      elements: [
        createShape({
          id: 'rise',
          x: 200,
          y: 200,
          width: 600,
          height: 400,
          fill: '#cc6633',
          animation: fx('auto', { duration: 4000 }),
        }),
      ],
    },
  ]
  return doc
}

/** count sound starts in a window (its own AudioBufferSourceNode) */
const countSounds = () => {
  const w = window as unknown as { __soundStarts: number }
  w.__soundStarts = 0
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
    w.__soundStarts += 1
    return start.apply(this, args)
  }
}
const starts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __soundStarts?: number }).__soundStarts ?? 0)

async function open(page: Page) {
  await fallbackFileApis(page)
  // every frame of the app counts into the top window
  await page.addInitScript(() => {
    const top = window.top as unknown as { __soundStarts: number }
    if (window === window.top) top.__soundStarts = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      ;(window.top as unknown as { __soundStarts: number }).__soundStarts += 1
      return start.apply(this, args)
    }
  })
  await page.goto('/')
  const doc = deck()
  await dropFile(
    page,
    `${doc.name}.glad`,
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  return editor(page, 'slides')
}

test("the presenter's slide plays each build with the audience window", async ({
  page,
  context,
}) => {
  const frame = await open(page)
  const audience = context.waitForEvent('page')
  await frame.getByRole('button', { name: 'Presenter view' }).click()
  const popup = await audience
  const presenter = frame.locator('[data-presenter]')
  const mine = presenter.locator('[data-presenter-slide] [data-el-id="build"]')
  const theirs = popup.locator('[data-audience-slide] [data-el-id="build"]')
  // the click build waits in both windows
  await expect(mine).toHaveClass(/artboard-anim-hidden/)
  await expect(theirs).toHaveClass(/artboard-anim-hidden/)
  await presenter.press('ArrowRight')
  await expect(mine).not.toHaveClass(/artboard-anim-hidden/)
  await expect(theirs).not.toHaveClass(/artboard-anim-hidden/)
  await expect(popup.locator('[data-audience-slide]')).toHaveAttribute('data-index', '0')
  // the next slide plays in in both windows at once
  await presenter.press('ArrowRight')
  await expect(popup.locator('[data-audience-slide]')).toHaveAttribute('data-index', '1')
  const running = (el: Element) =>
    el.getAnimations().filter((a) => a.playState === 'running').length
  await expect
    .poll(() => presenter.locator('[data-presenter-slide] [data-el-id="rise"]').evaluate(running))
    .toBeGreaterThan(0)
  await expect
    .poll(() => popup.locator('[data-audience-slide] [data-el-id="rise"]').evaluate(running))
    .toBeGreaterThan(0)
  await presenter.press('Escape')
  await expect.poll(() => popup.isClosed()).toBe(true)
})

test('a sound plays once whichever window is open', async ({ page, context }) => {
  const frame = await open(page)
  // the audience window open: the sounds play there only
  const audience = context.waitForEvent('page')
  await frame.getByRole('button', { name: 'Presenter view' }).click()
  const popup = await audience
  await popup.evaluate(countSounds)
  const presenter = frame.locator('[data-presenter]')
  await presenter.press('ArrowRight')
  await expect.poll(() => starts(popup)).toBe(1)
  await presenter.press('ArrowRight')
  await expect.poll(() => starts(popup)).toBe(2)
  expect(await starts(page)).toBe(0)
  await page.waitForTimeout(500)
  expect(await starts(popup)).toBe(2)
  await presenter.press('Escape')
  await expect(presenter).toHaveCount(0)

  // no audience window (pop-ups blocked): the presenter view plays them, once
  await frame.locator('body').evaluate(() => {
    window.open = () => null
  })
  await frame.getByRole('button', { name: 'Presenter view' }).click()
  await expect(presenter).toBeVisible()
  // it opens on the slide the last talk ended on, which comes in with its coin
  await expect.poll(() => starts(page)).toBe(1)
  // back to the first slide (silent, finished), then forward again: the coin once more
  await presenter.press('Home')
  await presenter.press('ArrowRight')
  await expect.poll(() => starts(page)).toBe(2)
  await page.waitForTimeout(500)
  expect(await starts(page)).toBe(2)
})

test('the next-slide preview stays still', async ({ page, context }) => {
  const frame = await open(page)
  const audience = context.waitForEvent('page')
  await frame.getByRole('button', { name: 'Presenter view' }).click()
  await audience
  const preview = frame.locator('[data-presenter] [data-next-slide]')
  const rise = preview.locator('[data-el-id="rise"]')
  await expect(rise).toBeVisible()
  await expect(rise).not.toHaveClass(/artboard-anim-hidden/)
  // while the current slide plays its build, the preview runs no animation
  await frame.locator('[data-presenter]').press('ArrowRight')
  for (let i = 0; i < 3; i++) {
    expect(await preview.evaluate((n) => n.getAnimations({ subtree: true }).length)).toBe(0)
    await page.waitForTimeout(150)
  }
  await expect(rise).not.toHaveClass(/artboard-anim-hidden/)
})
