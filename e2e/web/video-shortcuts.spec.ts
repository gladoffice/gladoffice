// SPDX-License-Identifier: Apache-2.0
// Keys and presses in a video (docs/spec/video.md, 2 and 3): the first key pressed as soon
// as the editor shows, and after a click on the canvas, reaches the editor every time; a
// clicked caption takes Delete and the arrows; a loop's segment, clips that start together,
// Undo after Enter in Scene length, captions past the end and the canvas's least height.
import {
  expect,
  test,
  type Browser,
  type FrameLocator,
  type Locator,
  type Page,
} from '@playwright/test'
import { createDocument, createShape } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

const RUNS = 20

/** a fresh page (cold start, as a first visit) on a new video, as soon as it shows */
async function newVideo(browser: Browser, baseURL: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await page.goto('/new/video')
  const frame = page.frameLocator('iframe[data-editor-kind="design"]')
  // the first moment the loading panel is gone and the empty scene ("Press T for text") is
  // on screen, as a user who waits for it sees it: the editor has the focus by then (handed
  // over later, the key went to the shell)
  const shown = await page.waitForFunction(
    () => {
      const editor = document.querySelector<HTMLIFrameElement>('iframe[data-editor-kind="design"]')
      if (document.querySelector('.editor-panel:not([hidden]) .editor-loading')) return false
      if (!editor?.contentDocument?.querySelector('.artboard-empty-title')) return false
      return { focused: document.activeElement === editor }
    },
    null,
    { polling: 10, timeout: 60_000 },
  )
  expect(await shown.jsonValue(), 'the editor has the focus when it shows').toEqual({
    focused: true,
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

/** a 5 s video: a 1–3 s box with a loop, two clips that start together, three captions */
function video(): ArtboardDocument {
  const doc = createDocument({ name: 'Keys', width: 1920, height: 1080 })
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
      time: { start: 1000, end: 3000 },
      animations: [{ effect: 'pulse', duration: 800, delay: 0, trigger: 'loop', order: 0 }],
    }),
  ]
  doc.audio = [
    { id: 'long', track: 'sfx', src: 'applause', name: 'Applause', start: 0, duration: 3000 },
    { id: 'short', track: 'sfx', src: 'click', name: 'Click', start: 0, duration: 400 },
  ]
  doc.captions = {
    cues: [
      { id: 'c1', start: 0, end: 1000, text: 'Hello' },
      { id: 'c2', start: 2000, end: 2500, text: 'World' },
      { id: 'late', start: 6000, end: 7000, text: 'Late' },
    ],
  }
  return doc
}

async function open(page: Page) {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = video()
  await dropFile(page, 'Keys.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await expect(frame.locator('[data-video-timeline]')).toBeVisible()
  return frame
}

/** press at a fraction of a handle's width and drag it `dx`, `dy` px in a few moves */
async function dragBy(page: Page, handle: Locator, dx: number, dy = 0, at = 0.5) {
  const box = (await handle.boundingBox())!
  const x = box.x + box.width * at
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y + (dy * i) / 5)
  await page.mouse.up()
}

test.describe('video timeline presses and keys', () => {
  test('a clicked caption takes Delete and the arrow keys', async ({ page }) => {
    const frame = await open(page)
    const cue = frame.locator('[data-cue="c1"]')
    await cue.click()
    await page.keyboard.press('ArrowRight')
    await expect(cue).toHaveAttribute('data-cue-start', '100')
    await page.keyboard.press('Delete')
    await expect(cue).toHaveCount(0)
    // the canvas's element is still there
    await expect(frame.locator('[data-time-bar="box"]')).toHaveCount(1)
  })

  test("a loop's segment sits in its bar and drags the bar", async ({ page }) => {
    const frame = await open(page)
    const bar = frame.locator('[data-time-bar="box"]')
    const seg = frame.locator('[data-segment="box:0"]')
    const b = (await bar.boundingBox())!
    const s = (await seg.boundingBox())!
    expect(s.x).toBeGreaterThanOrEqual(b.x - 1)
    expect(s.x + s.width).toBeLessThanOrEqual(b.x + b.width + 1)
    await expect(bar).toHaveAttribute('aria-label', /from 1\.0 s to 3\.0 s/)
    await dragBy(page, seg, 40)
    await expect(bar).not.toHaveAttribute('aria-label', /from 1\.0 s to 3\.0 s/)
  })

  test('clips that start together on one lane can both be seen and pressed', async ({ page }) => {
    const frame = await open(page)
    const short = frame.locator('[data-clip="short"]')
    await expect(short).toBeVisible()
    await expect(frame.locator('[data-clip="long"]')).toBeVisible()
    // the shorter clip is on top where they overlap
    const top = await short.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return hit?.closest('[data-clip]')?.getAttribute('data-clip')
    })
    expect(top).toBe('short')
  })

  test('Ctrl+Z right after Enter in Scene length undoes the length', async ({ page }) => {
    const frame = await open(page)
    const clock = frame.locator('[data-clock]')
    await expect(clock).toContainText('/ 0:05')
    const field = frame.getByRole('textbox', { name: 'Scene length', exact: true })
    await field.fill('4')
    await field.press('Enter')
    await expect(clock).toContainText('/ 0:04')
    await page.keyboard.press('ControlOrMeta+z')
    await expect(clock).toContainText('/ 0:05')
    await expect(field).toHaveValue(/^5(\.0)?$/)
    // leaving the field writes nothing new (the row's name: a loop effect covers its bar)
    await frame.locator('[data-element-row="box"] [data-row-name]').click()
    await expect(clock).toContainText('/ 0:05')
  })

  test('a caption past the end is muted, and a new caption shows in the preview', async ({
    page,
  }) => {
    const frame = await open(page)
    const late = frame.locator('[data-cue="late"]')
    await expect(late).toHaveAttribute('data-cue-past', 'true')
    await expect(late).toHaveCSS('opacity', '0.5')
    await frame.locator('[data-add-caption]').click()
    const box = frame.locator('[data-cue-editor]')
    await box.fill('Fresh')
    await box.press('Enter')
    await expect(frame.locator('[data-preview-stage]')).toContainText('Fresh')
  })

  test('the timeline drawn as tall as it goes leaves the canvas 240 px', async ({ page }) => {
    const frame = await open(page)
    await dragBy(page, frame.locator('[data-timeline-resize]'), 0, -2000)
    const canvas = (await frame.locator('.artboard-viewport').boundingBox())!
    expect(canvas.height).toBeGreaterThanOrEqual(239)
  })
})
