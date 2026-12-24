// SPDX-License-Identifier: Apache-2.0
// A light field in a video document (docs/spec/video.md, 14): a ribbon that grows and waves
// plays on the preview stage (its canvas over the element changes while the timeline plays)
// and in the exported MP4, whose frames early and late in the scene differ. The document is
// a .glad dropped on the start page, as video-model3d.spec.ts does.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type FrameLocator } from '@playwright/test'
import type { LightFieldElement } from '../../packages/artboard/src/types'
import { createDocument } from '../../packages/artboard/src/utils/factory'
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

/** Mediabunny's browser bundle, put into the test page to read the export back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)
test.use({ bypassCSP: true })
test.setTimeout(240_000)

/** a short hash of the stage canvas's pixels */
async function stagePixels(frame: FrameLocator): Promise<string> {
  return frame
    .locator('.stage-scene canvas[data-lightfield-clip]')
    .first()
    .evaluate((canvas: HTMLCanvasElement) => {
      const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
      let h = 0
      let lit = 0
      for (let i = 0; i < data.length; i += 4) {
        h = (h * 31 + data[i]! + data[i + 1]! * 7 + data[i + 2]! * 13 + data[i + 3]! * 17) | 0
        if (data[i + 3]! > 8) lit++
      }
      return `${h}:${lit}`
    })
}

test("a light field plays in a video and the exported MP4's frames change", async ({
  page,
  browserName,
}, testInfo) => {
  const doc = createDocument({ name: 'Silk', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = doc.pages[0]!
  scene.advanceAfter = 4000
  scene.background = '#070a1c'
  const field: LightFieldElement = {
    id: 'silk',
    type: 'lightfield',
    name: 'Silk',
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    rotation: 0,
    opacity: 1,
    field: {
      seed: 3,
      layers: [{ kind: 'strands', form: 'ribbon', count: 60, points: 160 }],
      keys: {
        'layers.0.reveal': [
          { at: 0, value: 0.1 },
          { at: 1500, value: 1, ease: 'reveal' },
        ],
        'layers.0.amp': [
          { at: 0, value: 0 },
          { at: 1500, value: 215, ease: 'settle' },
        ],
      },
    },
  }
  scene.elements = [field]

  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Silk.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  const timeline = frame.locator('[data-video-timeline]')
  await expect(timeline.locator('[data-clock]')).toHaveText('0:00.0 / 0:04.0')

  // the stage draws it over the element; its drawing loads on first use, so the first frame is
  // up before the clock starts, or a slow load would see only the frame the scene ends on
  await timeline.getByRole('button', { name: 'Back to start', exact: true }).click()
  const stage = frame.locator('.stage-scene canvas[data-lightfield-clip]').first()
  await expect(stage).toBeAttached({ timeout: 30_000 })
  // its frame changes while it plays (two different frames seen)
  const seen = new Set<string>([await stagePixels(frame)])
  const play = timeline.getByRole('button', { name: 'Play', exact: true })
  await play.click()
  await expect
    .poll(async () => seen.add(await stagePixels(frame)).size, { timeout: 10_000 })
    .toBeGreaterThan(1)
  // something is drawn at all
  expect(Number((await stagePixels(frame)).split(':')[1])).toBeGreaterThan(0)
  await expect(play).toBeVisible({ timeout: 10_000 })

  // Playwright's WebKit cannot decode the video back: the export is checked elsewhere
  if (browserName === 'webkit') return

  // the export: MP4, 720p
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export (design|video)/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as Video').click()
  for (const label of ['MP4', '720p', '30 fps'])
    await dialog.getByRole('button', { name: label, exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 170_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  expect(download.suggestedFilename()).toMatch(/\.mp4$/)
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const bytes = readFileSync(path)

  // read back in the page: the whole frame early and late
  await page.addScriptTag({ content: MEDIABUNNY })
  const got = await page.evaluate(
    async ({ b64 }) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const bin = atob(b64)
      const data = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const track = (await input.getPrimaryVideoTrack())!
      const sink = new mb.CanvasSink(track)
      const at = async (t: number) => {
        const canvas = (await sink.getCanvas(t))!.canvas as HTMLCanvasElement
        return [...canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data]
      }
      const [early, late] = [await at(0.2), await at(3.6)]
      let changed = 0
      let lit = 0
      for (let i = 0; i < early.length; i += 4) {
        if (
          Math.abs(early[i]! - late[i]!) +
            Math.abs(early[i + 1]! - late[i + 1]!) +
            Math.abs(early[i + 2]! - late[i + 2]!) >
          48
        )
          changed++
        // brighter than the dark scene: the light is drawn
        if (late[i]! + late[i + 1]! + late[i + 2]! > 120) lit++
      }
      return {
        mime: await input.getMimeType(),
        duration: await input.computeDuration(),
        changed: changed / (early.length / 4),
        lit: lit / (late.length / 4),
      }
    },
    { b64: bytes.toString('base64') },
  )
  expect(got.mime).toContain('video/mp4')
  expect(got.duration).toBeCloseTo(4, 0)
  expect(got.lit).toBeGreaterThan(0.005)
  expect(got.changed).toBeGreaterThan(0.005)
})
