// SPDX-License-Identifier: Apache-2.0
// The video timeline in the browser (docs/spec/video.md, 3): trimming a time bar, a
// scene's length, the playhead's frame, Play with sound to the end, one drag one undo
// step, and no timeline code in a design.
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, featureVideo, featureVideoOff } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

const fx = (effect: ElementAnimation['effect'], extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 400, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

/** a two-scene video: a timed square on the first scene, a sound effect clip */
function video(): ArtboardDocument {
  const doc = createDocument({ name: 'Timeline', width: 1920, height: 1080 })
  doc.kind = 'video'
  const first = doc.pages[0]!
  first.advanceAfter = 1500
  first.elements = [
    createShape({ id: 'back', x: 0, y: 0, width: 1920, height: 1080, fill: '#223344' }),
    createShape({
      id: 'timed',
      x: 200,
      y: 200,
      width: 400,
      height: 400,
      fill: '#cc6633',
      time: { start: 500, end: 1200 },
      animation: fx('fade'),
    }),
  ]
  const second = createPage('#ffffff')
  second.advanceAfter = 1000
  doc.pages.push(second)
  doc.audio = [
    { id: 'clip', track: 'sfx', src: 'applause', name: 'Applause', start: 200, duration: 800 },
  ]
  return doc
}

async function open(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'design')
}

/** drag a handle by `dx` px in a few moves */
async function dragBy(page: Page, handle: Locator, dx: number) {
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y)
  await page.mouse.up()
}

test.describe('video timeline', () => {
  test('the time shows beside the pointer while a bar is dragged', async ({ page }) => {
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    const bar = timeline.locator('[data-time-bar="timed"]')
    const box = (await bar.boundingBox())!
    const label = await bar.getAttribute('aria-label')
    // Move the bar beyond the fade segment and before its trim handle.
    const x = box.x + box.width * 0.8
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= 4; i++) await page.mouse.move(x + i * 10, y)
    // the moved bar's start on the video's clock, as the transport clock writes it
    await expect(frame.locator('[data-drag-time]')).toHaveText(/^0:0\d\.\d$/)
    await page.mouse.up()
    await expect(frame.locator('[data-drag-time]')).toHaveCount(0)
    await expect(bar).not.toHaveAttribute('aria-label', label!)
    await page.keyboard.press('ControlOrMeta+z')
    await expect(bar).toHaveAttribute('aria-label', label!)
  })

  test('dragging a time bar edge trims the element', async ({ page }) => {
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    await expect(timeline).toBeVisible()
    const bar = timeline.locator('[data-time-bar="timed"]')
    const before = (await bar.boundingBox())!
    // the end edge 40 px left: the element ends earlier
    await dragBy(page, bar.locator('[data-trim="end"]'), -40)
    const after = (await bar.boundingBox())!
    expect(after.x).toBeCloseTo(before.x, 0)
    expect(after.width).toBeLessThan(before.width - 30)
    await expect(bar).toHaveAttribute('aria-label', /from 0\.5 s to 0\.[0-9] s/)
  })

  test("dragging a scene's edge sets its length", async ({ page }) => {
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    const scene = timeline.locator('[data-scene="0"]')
    await expect(scene).toHaveAttribute('aria-label', /1\.5 s/)
    // at the default zoom (80 px a second) 80 px is a second
    await dragBy(page, timeline.locator('[data-scene-edge]').first(), 80)
    await expect(scene).toHaveAttribute('aria-label', /2\.5 s/)
    await expect(timeline.locator('[data-clock]')).toContainText('/ 0:03.5')
  })

  test('the playhead shows the frame the export draws', async ({ page }) => {
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    const ruler = timeline.locator('[data-ruler]')
    const box = (await ruler.boundingBox())!
    const pxPerMs = 80 / 1000
    const at = async (ms: number) => {
      await page.mouse.click(box.x + ms * pxPerMs + 1, box.y + box.height / 2)
      const stage = frame.locator('[data-preview-stage]')
      await expect(stage).toBeVisible()
      const el = stage.locator('[data-el-id="timed"]').first()
      return el.evaluate((n) => Number(getComputedStyle(n).opacity))
    }
    // outside its time the timed element is not drawn, inside it is (its fade has ended)
    expect(await at(300)).toBe(0)
    expect(await at(1000)).toBe(1)
    expect(await at(1300)).toBe(0)
    // Esc returns to the editing canvas
    await page.keyboard.press('Escape')
    await expect(frame.locator('[data-preview-stage]')).toHaveCount(0)
  })

  test('Play plays the scenes with their sound and stops at the end', async ({ page }) => {
    // the editor is a frame of the app: every frame counts into the top window
    await page.addInitScript(() => {
      const top = window.top as Window & { __sources?: number }
      if (window === window.top) top.__sources = 0
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
        top.__sources = (top.__sources ?? 0) + 1
        return start.apply(this, args)
      }
    })
    const frame = await open(page, video())
    const timeline = frame.locator('[data-video-timeline]')
    // a sound still being made when its 0.8 s are over plays nothing; the wave is drawn from it
    const drawn = (wave: HTMLCanvasElement) =>
      wave
        .getContext('2d')!
        .getImageData(0, 0, wave.width, wave.height)
        .data.some((v) => v > 0)
    await expect
      .poll(() => timeline.locator('.clip-wave').evaluate(drawn), { timeout: 30_000 })
      .toBe(true)
    await timeline.locator('[data-play]').click()
    await expect(timeline.locator('[data-play]')).toHaveAttribute('aria-pressed', 'true')
    // the second scene comes on show as the playhead reaches it
    await expect(timeline.locator('[data-scene="1"]')).toHaveAttribute('aria-current', 'true', {
      timeout: 5000,
    })
    await expect(timeline.locator('[data-play]')).toHaveAttribute('aria-pressed', 'false', {
      timeout: 5000,
    })
    await expect(timeline.locator('[data-clock]')).toHaveText('0:02.5 / 0:02.5')
    const sources = await page.evaluate(() => (window as Window & { __sources?: number }).__sources)
    expect(sources).toBeGreaterThan(0)
  })

  test('Play and Play full screen run on through scenes with text to the end of the video', async ({
    page,
  }) => {
    // three scenes, each with a text box whose stored height is not the one it measures:
    // the editing canvas writes the measured height as each scene comes on under the stage
    const doc = createDocument({ name: 'Through', width: 1920, height: 1080 })
    doc.kind = 'video'
    doc.pages[0]!.advanceAfter = 1000
    doc.pages.push(createPage('#ffffff'), createPage('#eeeeee'))
    doc.pages.forEach((scene, i) => {
      scene.advanceAfter = 1000
      scene.elements.push(
        createText({
          text: `Scene ${i + 1}: a line long enough to wrap in its narrow box`,
          fontSize: 64,
          x: 100,
          y: 100,
          width: 500,
          height: 10,
        }),
      )
    })
    const frame = await open(page, doc)
    const timeline = frame.locator('[data-video-timeline]')
    const play = timeline.locator('[data-play]')
    const clock = timeline.locator('[data-clock]')
    // each scene is current for 1 s: the order is recorded in the page as it happens, so a
    // slow poll cannot miss a scene's turn
    await timeline.evaluate((root) => {
      const seen: string[] = []
      const note = () => {
        const now = root.querySelector('[data-scene][aria-current="true"]')
        const scene = now?.getAttribute('data-scene')
        if (scene != null && seen.at(-1) !== scene) seen.push(scene)
      }
      note()
      new MutationObserver(note).observe(root, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-current'],
      })
      ;(window as Window & { __scenes?: string[] }).__scenes = seen
    })
    await play.click()
    await expect(play).toHaveAttribute('aria-pressed', 'false', { timeout: 8000 })
    await expect(clock).toHaveText('0:03.0 / 0:03.0')
    const scenes = await timeline.evaluate(
      () => (window as Window & { __scenes?: string[] }).__scenes ?? [],
    )
    expect(scenes).toEqual(['0', '1', '2'])
    // Play full screen from the start: on to the end, still full screen there
    await frame.getByRole('button', { name: 'Back to start' }).click()
    await frame.locator('[data-preview-stage]').click()
    await frame.getByRole('button', { name: 'Play full screen' }).first().click()
    const full = frame.locator('[data-play-full-screen]')
    await expect(full).toBeVisible()
    await expect(clock).toHaveText('0:03.0 / 0:03.0', { timeout: 8000 })
    await expect(full).toBeVisible()
  })

  test('a video with library music shows a beat grid and bars snap to beats', async ({ page }) => {
    const doc = video()
    // a 3 s first scene, the square from 0.5 s to 0.9 s, without its fade (whose segment
    // would cover the whole bar and take the drag)
    doc.pages[0]!.advanceAfter = 3000
    doc.pages[0]!.elements[1]!.time = { start: 500, end: 900 }
    delete doc.pages[0]!.elements[1]!.animation
    // a library piece at 130 bpm: beats at 0, 462, 923, 1385 … ms, off the 100 ms grid
    doc.audio!.push({
      id: 'song',
      track: 'music',
      src: 'applause',
      name: 'Song',
      piece: 'song',
      start: 0,
      duration: 4000,
      bpm: 130,
      beatsPerBar: 4,
    })
    const frame = await open(page, doc)
    const timeline = frame.locator('[data-video-timeline]')
    const toggle = timeline.getByRole('button', { name: 'Beat grid' })
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(timeline.locator('[data-bar-mark]').first()).toBeAttached()
    await expect(timeline.locator('[data-bar-line]').first()).toBeAttached()
    // 66 px at the default 80 px a second: 825 ms, to 1.325 s, which snaps to the beat at
    // 1.385 s (the end, at 1.725 s, is too far from a beat to snap)
    const bar = timeline.locator('[data-time-bar="timed"]')
    await dragBy(page, bar, 66)
    await expect(bar).toHaveAttribute('aria-label', /from 1\.4 s to 1\.8 s/)
    await page.keyboard.press('ControlOrMeta+z')
    // the grid off: the same drag lands on the 100 ms grid
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(timeline.locator('[data-beat-mark]')).toHaveCount(0)
    await expect(bar).toHaveAttribute('aria-label', /from 0\.5 s to 0\.9 s/)
    await dragBy(page, bar, 66)
    await expect(bar).toHaveAttribute('aria-label', /from 1\.3 s to 1\.7 s/)
  })

  test('a piece trimmed at its start keeps its beats on the grid', async ({ page }) => {
    const doc = video()
    // the picker rendered a 120 bpm piece from 1.25 s in: its beats play at 0.25 s, 0.75 s …
    // on the video's clock (the piece's beats 3, 4, 5: the second starts its bar 2)
    doc.audio!.push({
      id: 'song',
      track: 'music',
      src: 'applause',
      name: 'Song',
      piece: 'song',
      start: 0,
      duration: 2500,
      bpm: 120,
      beatsPerBar: 4,
      pieceStart: 1250,
    })
    const frame = await open(page, doc)
    const marks = frame.locator('[data-video-timeline] [data-ruler] [data-beat-mark]')
    await expect(marks.first()).toBeAttached()
    const lefts = await marks.evaluateAll((els) =>
      els.slice(0, 3).map((el) => parseFloat((el as HTMLElement).style.left)),
    )
    const beat = lefts[1]! - lefts[0]!
    expect(lefts[2]! - lefts[1]!).toBeCloseTo(beat, 1)
    // a quarter of a second in (half a beat), not at 0 as an untrimmed piece's grid would be
    expect(lefts[0]!).toBeCloseTo(beat / 2, 1)
    await expect(marks.first()).not.toHaveAttribute('data-bar-mark')
    await expect(marks.nth(1)).toHaveAttribute('data-bar-mark', '')
  })

  test('the timeline is not loaded in a design', async ({ page }) => {
    const scripts: string[] = []
    page.on('response', async (r) => {
      if (r.request().resourceType() === 'script') scripts.push(await r.text().catch(() => ''))
    })
    const doc = video()
    doc.kind = 'design'
    delete doc.audio
    const frame = await open(page, doc)
    await expect(frame.locator('.gladoffice-file-menu-trigger')).toBeVisible()
    await expect(frame.locator('[data-video-timeline]')).toHaveCount(0)
    expect(scripts.some((s) => s.includes('data-video-timeline'))).toBe(false)
  })
})
