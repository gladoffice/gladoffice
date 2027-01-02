// SPDX-License-Identifier: Apache-2.0
// Record the presentation (docs/spec/editors/design-slide-tools.md, Record a talk): a talk is
// recorded from a made microphone and camera, saved, reopened and exported as a video of its slides.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { createDocument, createPage, createShape } from '../../packages/artboard/src/utils/factory'
import { GLAD_MIME, gladBytes, gladDocument } from './glad-file'
import { dropFile, editor, fallbackFileApis, repoRoot, savedSession } from './helpers'

// the reader of the exported file goes in as an inline script, which the app's CSP forbids
test.use({ bypassCSP: true })

/** a microphone that is only a tone in a stream and a camera that is a grey canvas: nothing is
 * opened and nothing is heard */
const madeDevices = () =>
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: async () => [],
      getUserMedia: async (asked: MediaStreamConstraints) => {
        if (asked.video) {
          const canvas = Object.assign(document.createElement('canvas'), {
            width: 640,
            height: 360,
          })
          const draw = canvas.getContext('2d')!
          setInterval(() => {
            draw.fillStyle = '#808080'
            draw.fillRect(0, 0, 640, 360)
          }, 40)
          return canvas.captureStream(24)
        }
        const context = new AudioContext()
        const tone = context.createOscillator()
        const out = context.createMediaStreamDestination()
        tone.connect(out)
        tone.start()
        await context.resume()
        return out.stream
      },
    },
  })

/** a white slide with a black box clicked in, then a black slide */
function deck() {
  const doc = createDocument({ name: 'Talk', width: 640, height: 360 })
  doc.kind = 'deck'
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = [
    createShape({
      id: 'box',
      x: 170,
      y: 80,
      width: 300,
      height: 200,
      fill: '#000000',
      animation: { effect: 'fade', trigger: 'click', duration: 0, delay: 0, order: 0 },
    }),
  ]
  doc.pages.push(createPage('#000000'))
  return doc
}

/** the brightness of the middle, of the top left corner and of the camera's corner at each time
 * (ms), and whether there is sound */
async function look(page: Page, bytes: Buffer, times: number[]) {
  await page.addScriptTag({
    path: join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  })
  return page.evaluate(
    async ({ b64, times }) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const sink = new mb.CanvasSink((await input.getPrimaryVideoTrack())!)
      const seen: { middle: number; corner: number; camera: number }[] = []
      for (const t of times) {
        const canvas = (await sink.getCanvas(t / 1000))!.canvas as HTMLCanvasElement
        const at = (x: number, y: number) =>
          canvas.getContext('2d')!.getImageData(x, y, 1, 1).data[1]!
        seen.push({
          middle: at(canvas.width / 2, canvas.height / 2),
          corner: at(20, 20),
          camera: at(canvas.width - 60, canvas.height - 40),
        })
      }
      return {
        seen,
        sound: !!(await input.getPrimaryAudioTrack()),
        length: (await input.computeDuration()) * 1000,
      }
    },
    { b64: bytes.toString('base64'), times },
  )
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'webkit', 'WebKit in Playwright cannot decode the video back')
  // a video drawn frame by frame on a slow machine
  test.setTimeout(480_000)
  await fallbackFileApis(page)
  await page.addInitScript(madeDevices)
  await page.goto('/')
})

async function openDialog(frame: FrameLocator) {
  await frame.locator('[data-show-menu-button]').click()
  await frame.locator('[data-record-talk-open]').click()
}

/** record both slides, the box clicked in, from the open dialog, which comes back */
async function record(page: Page, frame: FrameLocator) {
  await frame.locator('[data-talk-record]').click()
  const time = frame.locator('.present-mode [data-talk-mark] .time')
  await expect(time).toBeVisible({ timeout: 60_000 })
  // on the recording's clock, so a slide is on show long enough to be a scene on a slow machine
  const seconds = async () => Number((await time.textContent())!.slice(-2))
  const goOn = async () => {
    const from = await seconds()
    await expect.poll(seconds).toBeGreaterThan(from + 1)
  }
  await goOn()
  await page.keyboard.press('ArrowRight')
  await goOn()
  await page.keyboard.press('ArrowRight')
  await expect(frame.locator('[role="toolbar"]').getByText('2 / 2')).toBeAttached()
  await goOn()
  await page.keyboard.press('Escape')
  await expect(frame.locator('[data-talk-export]')).toBeVisible()
  await expect(frame.locator('.present-mode')).toHaveCount(0)
}

async function saveTalk(page: Page) {
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  const saved = await readFile((await (await download).path())!)
  return { saved, recording: (await gladDocument(saved)).recording! }
}

/** export the video from the open dialog */
async function exportVideo(page: Page, frame: FrameLocator) {
  await frame.locator('[data-talk-export]').click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  for (const label of ['WebM', 'Page size', '30 fps'])
    await dialog.getByRole('button', { name: label, exact: true }).click()
  const video = page.waitForEvent('download', { timeout: 360_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  return readFile((await (await video).path())!)
}

test('a talk is recorded, saved, reopened and exported as a video', async ({ page }) => {
  await dropFile(page, 'Talk.glad', gladBytes(deck()), GLAD_MIME)
  let frame = await editor(page, 'slides')
  await openDialog(frame)
  await record(page, frame)
  const { saved, recording } = await saveTalk(page)
  // a clip for each slide
  expect(recording.voice).toHaveLength(2)
  for (const clip of recording.voice!) expect(clip.src).toMatch(/^data:audio\//)
  expect(recording).not.toHaveProperty('camera')
  expect(recording.slides.map((s) => s.clicks?.length)).toEqual([1, undefined])
  expect(recording.duration - recording.slides[1]!.at).toBeGreaterThan(1000)

  // reloaded before the session knows of the save, the app reports changes it does not have
  await expect.poll(async () => (await savedSession(page)).tabs[0]?.dirty).toBe(false)
  await page.reload()
  await dropFile(page, 'Talk again.glad', saved, GLAD_MIME)
  frame = await editor(page, 'slides')
  await openDialog(frame)
  const file = await exportVideo(page, frame)

  const click = recording.slides[0]!.clicks![0]!
  const next = recording.slides[1]!.at
  const made = await look(page, file, [click - 200, click + 200, next + 200])
  expect(made.sound).toBe(true)
  expect(Math.abs(made.length - recording.duration)).toBeLessThan(200)
  const [before, after, second] = made.seen
  expect([before!.middle > 200, before!.corner > 200]).toEqual([true, true])
  expect([after!.middle < 60, after!.corner > 200]).toEqual([true, true])
  expect([second!.middle < 60, second!.corner < 60]).toEqual([true, true])
})

test('a talk with the camera is exported with the picture in its corner, and to PowerPoint as its narration', async ({
  page,
}) => {
  await dropFile(page, 'Talk.glad', gladBytes(deck()), GLAD_MIME)
  const frame = await editor(page, 'slides')
  await openDialog(frame)
  // the label, as a person does: the box itself is out of sight, and Firefox's click misses it
  await frame.locator('label', { has: frame.locator('[data-talk-camera]') }).click()
  await expect(frame.locator('[data-talk-preview]')).toBeVisible()
  await record(page, frame)
  await expect(frame.locator('[data-talk-look]')).toBeVisible()
  const file = await exportVideo(page, frame)
  await expect(frame.getByRole('dialog', { name: 'Export' })).toHaveCount(0)
  const { recording } = await saveTalk(page)
  expect(recording.camera!.clips).toHaveLength(2)
  const [, second] = recording.camera!.clips
  const grey = (n: number) => n > 90 && n < 170
  const made = await look(page, file, [second!.at - 300, second!.at + 700])
  expect(made.seen.map((at) => grey(at.camera))).toEqual([true, true])
  expect(made.seen.map((at) => grey(at.corner))).toEqual([false, false])

  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export / }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export', exact: true })
  await dialog.getByTitle('Export as PowerPoint', { exact: true }).click()
  const pptx = page.waitForEvent('download', { timeout: 120_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const files = Object.entries(unzipSync(await readFile((await (await pptx).path())!)))
  const count = (end: string) => files.filter(([name]) => name.endsWith(end)).length
  expect(count('.m4a')).toBe(2)
  const notice = frame.getByText(/PowerPoint leaves out: .*Times of the clicks/)
  await expect(notice).toBeVisible()
  // a browser without an H.264 encoder says that the picture is missing
  const without = (await notice.textContent())!.includes('Camera picture')
  expect(count('.mp4')).toBe(without ? 0 : 2)
})
