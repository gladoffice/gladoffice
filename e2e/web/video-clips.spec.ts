// SPDX-License-Identifier: Apache-2.0
// Video and audio elements as clips in a video document (docs/spec/video.md, 11): a video
// inserted on an empty, shorter scene gives the scene its length; trimming (the source
// stays put), slipping (the source moves) and splitting at the playhead on the timeline; a
// trimmed, sped-up, looped audio clip exports with its sound where it shows.
// fixtures/generated/clip.webm (1 s, no sound) and tone.wav (0.5 s sine): ffmpeg test patterns.
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { createMedia } from '../../packages/artboard/src/media/media'
import { planVideo } from '../../packages/artboard/src/export/video/plan'
import type { ArtboardDocument, MediaElement } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureVideo, featureVideoOff)

const clipFile = resolve(repoRoot, 'fixtures/generated/clip.webm')
const dataUrl = (file: string, mime: string) =>
  `data:${mime};base64,${readFileSync(resolve(repoRoot, file)).toString('base64')}`

/** Mediabunny's browser bundle, put into the test page to read the export back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)
test.use({ bypassCSP: true })

async function open(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, `${doc.name}.glad`, gladBytes(doc), GLAD_MIME)
  return editor(page, 'design')
}

/** drag a handle by `dx` px in a few moves, as a hand does, maybe holding Alt */
async function dragBy(page: Page, handle: Locator, dx: number, alt = false) {
  // hover waits until the handle stands still: the timeline takes its height a frame after it opens
  await handle.hover()
  const box = (await handle.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  if (alt) await page.keyboard.down('Alt')
  await page.mouse.down()
  for (let i = 1; i <= 5; i++) await page.mouse.move(x + (dx * i) / 5, y)
  await page.mouse.up()
  if (alt) await page.keyboard.up('Alt')
}

const video = (over: Partial<MediaElement> = {}): MediaElement => ({
  ...createMedia({
    kind: 'video',
    src: dataUrl('fixtures/generated/clip.webm', 'video/webm'),
    mimeType: 'video/webm',
    name: 'Clip',
    x: 160,
    y: 90,
    width: 960,
    height: 540,
  }),
  id: 'v',
  duration: 1000,
  ...over,
})

test("a dropped video becomes a clip the scene's length", async ({ page }) => {
  const doc = createDocument({ name: 'Clips', width: 1920, height: 1080 })
  doc.kind = 'video'
  // an empty first scene shorter than the clip, a second of 1 s
  doc.pages[0]!.advanceAfter = 500
  const second = createPage('#ffffff')
  second.advanceAfter = 1000
  doc.pages.push(second)
  const frame = await open(page, doc)
  const timeline = frame.locator('[data-video-timeline]')
  await expect(timeline.locator('[data-clock]')).toHaveText('0:00.0 / 0:01.5')
  // Elements › Video: the clip goes in as a drop does (the editor's addElements)
  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-media-input]').setInputFiles(clipFile)
  await expect(frame.locator('[data-el-type="media"]:not([data-page-thumb] *)')).toHaveCount(1)
  // the scene took the clip's length: 1 s + 1 s
  await expect(timeline.locator('[data-clock]')).toHaveText('0:00.0 / 0:02.0')
  // its bar covers the scene, frames along it; it plays by itself (no Play effect)
  const bar = timeline.locator('[data-time-bar]').first()
  await expect(bar).toHaveAttribute('aria-label', /from 0\.0 s to 1\.0 s/)
  await expect(bar.locator('[data-clip-thumbs] img').first()).toBeVisible()
  await expect(timeline.locator('[data-segment]')).toHaveCount(0)
})

test('trimming and splitting a video on the timeline', async ({ page }) => {
  const doc = createDocument({ name: 'Clips', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = doc.pages[0]!
  scene.advanceAfter = 3000
  scene.elements = [
    createShape({ id: 'back', x: 0, y: 0, width: 1920, height: 1080, fill: '#223344' }),
    video({ time: { start: 1000, end: 2000 }, clip: { offset: 0, rate: 0.5 } }),
  ]
  const frame = await open(page, doc)
  const timeline = frame.locator('[data-video-timeline]')
  const bar = timeline.locator('[data-time-bar="v"]')
  const extent = timeline.locator('[data-source-extent="v"]')
  // at 0.5× the 1 s source fills 2 s of the scene from the clip's start
  const source = (await extent.boundingBox())!
  const before = (await bar.boundingBox())!
  expect(source.x).toBeCloseTo(before.x, 0)
  expect(source.width).toBeCloseTo(before.width * 2, -1)

  // a trim: the left edge moves the start and the offset, the source stays where it was
  await dragBy(page, bar.locator('[data-trim="start"]'), 24)
  const trimmed = (await bar.boundingBox())!
  expect(trimmed.x).toBeGreaterThan(before.x + 15)
  expect((await extent.boundingBox())!.x).toBeCloseTo(source.x, 0)
  await expect(bar).toHaveAttribute('aria-label', /from 1\.[2-4] s to 2\.0 s/)

  // Alt: a slip moves the start only, so the source moves with the bar
  await dragBy(page, bar.locator('[data-trim="start"]'), 16, true)
  const slipped = (await bar.boundingBox())!
  expect(slipped.x).toBeGreaterThan(trimmed.x + 10)
  expect((await extent.boundingBox())!.x).toBeGreaterThan(source.x + 10)

  // S at the playhead splits it in two that meet there
  const ruler = timeline.locator('[data-ruler]')
  const rulerBox = (await ruler.boundingBox())!
  await ruler.click({ position: { x: slipped.x + slipped.width / 2 - rulerBox.x, y: 5 } })
  await bar.click()
  await page.keyboard.press('s')
  const bars = timeline.locator('[data-time-bar]')
  await expect(bars).toHaveCount(3)
  // the bar's menu splits too and sets the speed
  await bar.click({ button: 'right' })
  const menu = frame.locator('[data-clip-menu]')
  await expect(menu).toBeVisible()
  // the playhead sits on the new cut, so Split is off here: a disabled control shows
  // not-allowed (one shared rule, docs/spec/shell.md)
  const split = menu.locator('[data-clip-split]')
  await expect(split).toHaveCSS(
    'cursor',
    (await split.isDisabled()) ? 'not-allowed' : /pointer|default/,
  )
  await menu.locator('[data-clip-speed]').click()
  await menu.locator('[role="option"][data-value="2"]').click()
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  // each change was one undo step: undo the speed, the split, the slip and the trim
  for (let i = 0; i < 4; i++) await page.keyboard.press('ControlOrMeta+z')
  await expect(bars).toHaveCount(2)
  await expect(bar).toHaveAttribute('aria-label', /from 1\.0 s to 2\.0 s/)
})

test('a trimmed, sped-up clip exports with its sound', async ({
  page,
  browserName,
}, testInfo: TestInfo) => {
  test.skip(browserName === 'webkit', 'WebKit in Playwright cannot decode the video back')
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Clip sound', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = doc.pages[0]!
  scene.advanceAfter = 1500
  const tone: MediaElement = {
    ...createMedia({
      kind: 'audio',
      src: dataUrl('fixtures/generated/tone.wav', 'audio/wav'),
      mimeType: 'audio/wav',
      name: 'Tone',
    }),
    id: 'tone',
    duration: 500,
    loop: true,
    // shown from 0.4 s to 1.2 s: 100 ms into the tone, twice as fast, looped to fill
    time: { start: 400, end: 1200 },
    clip: { offset: 100, rate: 2 },
  }
  scene.elements = [video({ time: { start: 0, end: 1000 } }), tone]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Clip.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export video/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as Video').click()
  for (const label of ['WebM', '720p', '30 fps'])
    await dialog.getByRole('button', { name: label, exact: true }).click()
  await expect(dialog.getByRole('checkbox', { name: 'Sound' })).toBeChecked()
  const next = page.waitForEvent('download', { timeout: 170_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const bytes = readFileSync(path)
  const plan = planVideo(doc, { pages: [0], perPage: 5000 })

  await page.addScriptTag({ content: MEDIABUNNY })
  const got = await page.evaluate(async (b64) => {
    const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
    const bin = atob(b64)
    const data = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
    const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
    const audio = await input.getPrimaryAudioTrack()
    if (!audio) return null
    // the loudest sample in each 100 ms window
    const peaks: number[] = []
    for await (const sample of new mb.AudioSampleSink(audio).samples()) {
      const n = sample.numberOfFrames
      const plane = new Float32Array(n)
      sample.copyTo(plane, { planeIndex: 0, format: 'f32-planar' })
      for (let i = 0; i < n; i++) {
        const w = Math.floor((sample.timestamp + i / sample.sampleRate) * 10)
        peaks[w] = Math.max(peaks[w] ?? 0, Math.abs(plane[i]!))
      }
      sample.close()
    }
    return { duration: await audio.computeDuration(), peaks }
  }, bytes.toString('base64'))

  expect(got).not.toBeNull()
  expect(Math.abs(got!.duration - plan.duration / 1000)).toBeLessThan(0.1)
  // silent before the tone shows, sounding while it shows (looped at 2×), silent after
  expect(Math.max(...got!.peaks.slice(0, 3).map((p) => p ?? 0))).toBeLessThan(0.01)
  for (const w of [5, 7, 9, 11]) expect(got!.peaks[w] ?? 0).toBeGreaterThan(0.01)
  expect(Math.max(...got!.peaks.slice(13).map((p) => p ?? 0))).toBeLessThan(0.01)
})
