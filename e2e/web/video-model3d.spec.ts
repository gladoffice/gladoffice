// SPDX-License-Identifier: Apache-2.0
// A 3D clip in a video document (docs/spec/video.md, 12; scene3d.md, Phase 2 › Video): a 3D
// model whose cube moves 2 m in two seconds plays on the preview stage and in the exported
// MP4, whose frames early and late in the scene differ where the model is. The model is
// made by the 3D core under Bun (scripts/moving-cube.ts), as scene3d-video.spec.ts does.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { createModel3d } from '../../packages/artboard/src/model3d/camera'
import { createDocument, createShape } from '../../packages/artboard/src/utils/factory'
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
// the test page reads the file back with Mediabunny's bundle, put in as an inline script
test.use({ bypassCSP: true })
test.setTimeout(240_000)

/** the box of the model on the 1920 × 1080 scene */
const BOX = { x: 460, y: 140, width: 1000, height: 800 }

test("a 3D model in a video plays its animation and the exported MP4's frames change", async ({
  page,
  browserName,
}, testInfo) => {
  const glb = execFileSync('bun', [join(repoRoot, 'e2e/web/scripts/moving-cube.ts')], {
    maxBuffer: 16 * 1024 * 1024,
  })
  const doc = createDocument({ name: 'Moving cube', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = doc.pages[0]!
  scene.advanceAfter = 2000
  scene.elements = [
    createShape({ id: 'back', x: 0, y: 0, width: 1920, height: 1080, fill: '#ffffff' }),
    {
      ...createModel3d({
        src: `data:model/gltf-binary;base64,${glb.toString('base64')}`,
        // the cube's path: x from -1 to 1, 1 m tall
        bounds: { center: [0, 0.5, 0], radius: 1.6 },
        ...BOX,
        view: 'front',
        name: 'Moving cube',
      }),
      id: 'cube',
    },
  ]

  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Moving cube.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  const timeline = frame.locator('[data-video-timeline]')
  await expect(timeline.locator('[data-clock]')).toHaveText('0:00.0 / 0:02.0')

  // the preview: the model's clip is drawn over its poster and moves while the timeline plays
  const model = frame.locator('.artboard-viewport [data-model3d]').first()
  await expect(model).toBeVisible({ timeout: 30_000 })
  // the clip's first frame is up (its canvas over the poster) before the clock starts
  await page.waitForTimeout(2000)
  const before = await model.screenshot()
  await timeline.getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(async () => (await model.screenshot()).equals(before)).toBe(false)
  // the 2 s scene plays to its end and stops by itself
  await expect(timeline.getByRole('button', { name: 'Play', exact: true })).toBeVisible({
    timeout: 10_000,
  })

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

  // read back in the page: Mediabunny demuxes, WebCodecs decodes; the model's box early
  // and late, as output pixels (720p is the scene times 2/3)
  await page.addScriptTag({ content: MEDIABUNNY })
  const k = 720 / 1080
  const area = [BOX.x * k, BOX.y * k, BOX.width * k, BOX.height * k]
  const got = await page.evaluate(
    async ({ b64, area }) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const bin = atob(b64)
      const data = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const track = (await input.getPrimaryVideoTrack())!
      const sink = new mb.CanvasSink(track)
      const at = async (t: number) => {
        const canvas = (await sink.getCanvas(t))!.canvas as HTMLCanvasElement
        const [x, y, w, h] = area.map(Math.round) as [number, number, number, number]
        return [...canvas.getContext('2d')!.getImageData(x, y, w, h).data]
      }
      const [early, late] = [await at(0.2), await at(1.8)]
      let changed = 0
      for (let i = 0; i < early.length; i += 4)
        if (
          Math.abs(early[i]! - late[i]!) +
            Math.abs(early[i + 1]! - late[i + 1]!) +
            Math.abs(early[i + 2]! - late[i + 2]!) >
          48
        )
          changed++
      // how much of the box is not white: the model is drawn at all
      let drawn = 0
      for (let i = 0; i < late.length; i += 4)
        if (late[i]! + late[i + 1]! + late[i + 2]! < 600) drawn++
      return {
        mime: await input.getMimeType(),
        duration: await input.computeDuration(),
        changed: changed / (early.length / 4),
        drawn: drawn / (late.length / 4),
      }
    },
    { b64: bytes.toString('base64'), area },
  )
  expect(got.mime).toContain('video/mp4')
  expect(got.duration).toBeCloseTo(2, 0)
  // the cube is in the frame, and it moved between 0.2 s and 1.8 s
  expect(got.drawn).toBeGreaterThan(0.01)
  expect(got.changed).toBeGreaterThan(0.01)
})
