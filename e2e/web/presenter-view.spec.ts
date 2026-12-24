// SPDX-License-Identifier: Apache-2.0
// Presenter view plays the show (docs/spec/editors/presentation.md, Presenter view): the
// editor's page shows the slides to the audience, the presenter view opens in a new window
// and drives them; both play each build together, the sounds play once on the audience page,
// and the next-slide preview stays still. Audio is counted, not heard:
// AudioBufferSourceNode.start is wrapped in each window.
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { createMedia } from '../../packages/artboard/src/media/media'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  endShowFromPresenter,
  fallbackFileApis,
  openPresenterView,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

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
      notes: 'Say hello',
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
          // long enough that a slow machine still finds it running in one window after the other
          animation: fx('auto', { duration: 20_000 }),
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

async function open(page: Page, doc = deck()) {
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
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'slides')
}

test('the presenter window opens and the page shows the slides', async ({ page, context }) => {
  const frame = await open(page)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  await expect(frame.locator('[data-presenter-audience] [data-audience-slide]')).toBeVisible()
  await expect(popup.locator('[data-presenter]')).toContainText('Say hello')
  await expect(frame.locator('[data-presenter]')).toHaveCount(0)
  // the page's own keys drive the show; Esc there ends it and closes the presenter window
  await frame.locator('[data-audience-slide]').click()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[data-audience-slide]')).toHaveAttribute('data-index', '1')
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-audience-slide]')).toHaveCount(0)
  await expect.poll(() => popup.isClosed()).toBe(true)
})

test("the presenter's slide plays each build with the audience window", async ({
  page,
  context,
}) => {
  const frame = await open(page)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const presenter = popup.locator('[data-presenter]')
  const mine = presenter.locator('[data-presenter-slide] [data-el-id="build"]')
  const theirs = frame.locator('[data-audience-slide] [data-el-id="build"]')
  // the click build waits on both
  await expect(mine).toHaveClass(/artboard-anim-hidden/)
  await expect(theirs).toHaveClass(/artboard-anim-hidden/)
  await presenter.press('ArrowRight')
  await expect(mine).not.toHaveClass(/artboard-anim-hidden/)
  await expect(theirs).not.toHaveClass(/artboard-anim-hidden/)
  await expect(frame.locator('[data-audience-slide]')).toHaveAttribute('data-index', '0')
  // the next slide plays in on both at once
  await presenter.press('ArrowRight')
  await expect(frame.locator('[data-audience-slide]')).toHaveAttribute('data-index', '1')
  const running = (el: Element) =>
    el.getAnimations().filter((a) => a.playState === 'running').length
  await expect
    .poll(() => presenter.locator('[data-presenter-slide] [data-el-id="rise"]').evaluate(running))
    .toBeGreaterThan(0)
  await expect
    .poll(() => frame.locator('[data-audience-slide] [data-el-id="rise"]').evaluate(running))
    .toBeGreaterThan(0)
  await endShowFromPresenter(popup)
  await expect.poll(() => popup.isClosed()).toBe(true)
  await expect(frame.locator('[data-audience-slide]')).toHaveCount(0)
})

test('the sounds play once, on the audience page', async ({ page, context }) => {
  const frame = await open(page)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  await popup.evaluate(countSounds)
  const presenter = popup.locator('[data-presenter]')
  await presenter.press('ArrowRight')
  await expect.poll(() => starts(page)).toBe(1)
  await presenter.press('ArrowRight')
  await expect.poll(() => starts(page)).toBe(2)
  await page.waitForTimeout(500)
  expect(await starts(page)).toBe(2)
  expect(await starts(popup)).toBe(0)
  await endShowFromPresenter(popup)
  await expect.poll(() => popup.isClosed()).toBe(true)
})

test('a blocked pop-up leaves Open presenter view on the page', async ({ page, context }) => {
  const frame = await open(page)
  // the browser blocks the pop-up the first time
  await frame.locator('body').evaluate(() => {
    const open = window.open.bind(window)
    window.open = () => {
      window.open = open
      return null
    }
  })
  await openPresenterView(frame)
  const slide = frame.locator('[data-audience-slide]')
  await expect(slide).toBeVisible()
  // the show runs without it: the page's keys play the click build, with its pop, once
  await page.keyboard.press('ArrowRight')
  await expect(slide).toHaveAttribute('data-index', '0')
  await expect.poll(() => starts(page)).toBe(1)
  // a click opens the presenter window, which then drives the show
  const button = frame.locator('[data-open-presenter]')
  await expect(button).toHaveText('Open presenter view')
  const opened = context.waitForEvent('page')
  await button.click()
  const popup = await opened
  await expect(button).toHaveCount(0)
  await popup.locator('[data-presenter]').press('ArrowRight')
  await expect(slide).toHaveAttribute('data-index', '1')
  // closing it leaves the show running, and the button comes back
  await popup.close()
  await expect(slide).toBeVisible()
  await expect(button).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(slide).toHaveCount(0)
})

test('links in the presenter window move the show and open the web', async ({ page, context }) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'The site' }))
  const doc = deck()
  const box = { y: 200, width: 400, height: 300, fill: '#336699' }
  doc.pages[0]!.elements = [
    { ...createShape({ id: 'slide', x: 200, ...box }), link: { page: doc.pages[1]!.id } },
    { ...createShape({ id: 'site', x: 900, ...box }), link: { url: 'https://example.com/' } },
  ]
  const frame = await open(page, doc)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const mine = popup.locator('[data-presenter-slide]')
  const site = context.waitForEvent('page')
  await mine.locator('[data-el-id="site"]').click()
  await expect((await site).locator('body')).toHaveText('The site')
  await (await site).close()
  await expect(frame.locator('[data-audience-slide]')).toHaveAttribute('data-index', '0')
  await mine.locator('[data-el-id="slide"]').click()
  await expect(frame.locator('[data-audience-slide]')).toHaveAttribute('data-index', '1')
  await expect(mine.locator('[data-el-id="rise"]')).toHaveCount(1)
})

test("a clip played in the presenter window plays on the audience's page", async ({
  page,
  context,
}) => {
  const doc = deck()
  const bytes = readFileSync(resolve(repoRoot, 'fixtures/generated/clip.webm'))
  const src = `data:video/webm;base64,${bytes.toString('base64')}`
  doc.pages[0]!.elements = [
    {
      ...createMedia({ kind: 'video', src, mimeType: 'video/webm', width: 640, height: 360 }),
      loop: true,
    },
  ]
  const frame = await open(page, doc)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const mine = popup.locator('[data-presenter-slide] video')
  const theirs = frame.locator('[data-audience-slide] video')
  const at = (v: HTMLVideoElement) => (v.paused ? 0 : v.currentTime)
  await expect(theirs).toHaveJSProperty('paused', true)
  await mine.evaluate((v: HTMLVideoElement) => v.play())
  await expect.poll(() => theirs.evaluate(at)).toBeGreaterThan(0)
  await mine.evaluate((v: HTMLVideoElement) => v.pause())
  await expect(theirs).toHaveJSProperty('paused', true)
  // and the other way round
  await theirs.evaluate((v: HTMLVideoElement) => v.play())
  await expect.poll(() => mine.evaluate(at)).toBeGreaterThan(0)
})

test('the next-slide preview stays still', async ({ page, context }) => {
  const frame = await open(page)
  const opened = context.waitForEvent('page')
  await openPresenterView(frame)
  const popup = await opened
  const preview = popup.locator('[data-presenter] [data-next-slide]')
  const rise = preview.locator('[data-el-id="rise"]')
  await expect(rise).toBeVisible()
  await expect(rise).not.toHaveClass(/artboard-anim-hidden/)
  // while the current slide plays its build, the preview runs no animation
  await popup.locator('[data-presenter]').press('ArrowRight')
  for (let i = 0; i < 3; i++) {
    expect(await preview.evaluate((n) => n.getAnimations({ subtree: true }).length)).toBe(0)
    await page.waitForTimeout(150)
  }
  await expect(rise).not.toHaveClass(/artboard-anim-hidden/)
})
