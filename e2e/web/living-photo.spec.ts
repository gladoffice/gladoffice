// SPDX-License-Identifier: Apache-2.0
// Living Photo in the browser (docs/spec/living-photo.md, 3 and 5): a living picture plays in
// present mode and loops seamlessly (its frame at 0 and at the period are one), and the
// exported MP4 draws it from the runtime: the frame at 0 and the frame one period later
// match, the frame half a period in does not. The photo is drawn in the page (a sky with a
// sun over a striped sea), small, with a 4 s period: SwiftShader draws slowly.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { presetLayers } from '../../packages/living-photo/src/plan'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ImageElement } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'

const featureLiving = process.env.GLADOFFICE_FEATURE_LIVING === 'on'
test.skip(!featureLiving, 'Living Photo is off (FEATURE_LIVING)')
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Living Photo is checked in Chromium (spec 3.2)')
})
test.setTimeout(240_000)

/** the loop's period, ms */
const PERIOD = 4000
const W = 640
const H = 360

/** a sunset drawn in the page, as a JPEG data URL */
const photoUrl = (page: Page) =>
  page.evaluate(
    ({ w, h }) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d')!
      const sky = g.createLinearGradient(0, 0, 0, h * 0.55)
      sky.addColorStop(0, '#2b4a8a')
      sky.addColorStop(1, '#f2a65a')
      g.fillStyle = sky
      g.fillRect(0, 0, w, h * 0.55)
      g.fillStyle = '#ffd27a'
      g.beginPath()
      g.arc(w * 0.62, h * 0.5, h * 0.06, 0, Math.PI * 2)
      g.fill()
      for (let y = Math.round(h * 0.55); y < h; y += 4) {
        g.fillStyle = (y / 4) % 2 ? '#1d3557' : '#e07a3f'
        g.fillRect(0, y, w, 4)
      }
      return c.toDataURL('image/jpeg', 0.9)
    },
    { w: W, h: H },
  )

/** a one-page document whose picture fills the page and lives with a 4 s period */
function livingDoc(src: string, kind: 'deck' | 'design'): ArtboardDocument {
  const doc = createDocument({ name: 'Living', width: W, height: H })
  doc.kind = kind
  const picture: ImageElement = {
    ...createImage({ src, x: 0, y: 0, width: W, height: H }),
    id: 'sea',
    naturalAspect: W / H,
    living: { v: 1, seed: 7, layers: presetLayers('sea'), horizon: 0.55, sun: [0.62, 0.5] },
    animation: { effect: 'living-photo', trigger: 'loop', duration: PERIOD, delay: 0, order: 0 },
  }
  doc.pages[0]!.elements = [picture]
  // a period and a bit: frame 0 and the frame one period in are both in the video
  doc.pages[0]!.advanceAfter = PERIOD + 1000
  return doc
}

async function open(page: Page, kind: 'deck' | 'design') {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = livingDoc(await photoUrl(page), kind)
  await dropFile(
    page,
    'Living.glad',
    Buffer.from(JSON.stringify(doc)),
    'application/vnd.gladoffice+json',
  )
  return editor(page, kind === 'deck' ? 'slides' : 'design')
}

test('a living photo plays in present mode and frame at 0 equals frame at the period', async ({
  page,
}) => {
  const frame = await open(page, 'deck')
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const box = frame.locator('.artboard-tr [data-el-id="sea"] [data-living]').first()
  const canvas = box.locator('canvas[data-living-photo]')
  await expect(canvas).toBeAttached({ timeout: 60_000 })
  // it plays: the canvas changes by itself (the clocks' state is attached when it does not)
  const first = await canvas.screenshot()
  const clocks = () =>
    box.evaluate((node) =>
      JSON.stringify({
        canvases: node.querySelectorAll('canvas').length,
        size: [...node.querySelectorAll('canvas')].map((c) => [c.width, c.height]),
        clocks: node
          .getAnimations({ subtree: true })
          .map((a) => [a.playState, a.currentTime, (a.effect?.target as Element | null)?.tagName]),
      }),
    )
  try {
    await expect.poll(async () => (await canvas.screenshot()).equals(first)).toBe(false)
  } catch (err) {
    await test.info().attach('clocks', { body: await clocks(), contentType: 'application/json' })
    throw err
  }
  // every clock of the box held at a moment (the runtime draws at the clock's time)
  const at = async (ms: number) => {
    await box.evaluate((node, ms) => {
      for (const a of node.getAnimations({ subtree: true })) {
        a.pause()
        a.currentTime = ms
      }
    }, ms)
    // the runtime draws on its next frames (at most 30 a second)
    await page.waitForTimeout(400)
    return canvas.screenshot()
  }
  const start = await at(1000)
  const half = await at(1000 + PERIOD / 2)
  const period = await at(1000 + PERIOD)
  expect(period.equals(start)).toBe(true)
  expect(half.equals(start)).toBe(false)
})

/** Mediabunny's browser bundle, put into the test page to read the export back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

test.describe(() => {
  // the test page reads the file back with Mediabunny's bundle, put in as an inline script
  test.use({ bypassCSP: true })

  test('a living photo exports to MP4 whose first and last-plus-one frames match', async ({
    page,
  }, testInfo) => {
    const frame = await open(page, 'design')
    await frame.locator('.gladoffice-file-menu-trigger').click()
    await frame.getByRole('menuitem', { name: /^Export design/ }).click()
    const dialog = frame.getByRole('dialog', { name: 'Export' })
    await dialog.getByTitle('Export as Video').click()
    for (const label of ['MP4', 'Page size', '30 fps'])
      await dialog.getByRole('button', { name: label, exact: true }).click()
    const next = page.waitForEvent('download', { timeout: 200_000 })
    await dialog.getByRole('button', { name: 'Export', exact: true }).click()
    const download = await next
    expect(download.suggestedFilename()).toMatch(/\.mp4$/)
    const path = testInfo.outputPath(download.suggestedFilename())
    await download.saveAs(path)

    // read back in the page: frame 0, the frame one period in, and the one half a period in
    await page.addScriptTag({ content: MEDIABUNNY })
    const got = await page.evaluate(
      async ({ b64, period }) => {
        const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
        const bin = atob(b64)
        const data = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
        const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
        const track = (await input.getPrimaryVideoTrack())!
        const sink = new mb.CanvasSink(track)
        // the middle of the frame at `s` seconds (30 fps)
        const at = async (s: number) => {
          const canvas = (await sink.getCanvas(s + 1 / 60))!.canvas as HTMLCanvasElement
          const g = canvas.getContext('2d')!
          return g.getImageData(0, 0, canvas.width, canvas.height).data
        }
        const [zero, half, one] = [await at(0), await at(period / 2000), await at(period / 1000)]
        /** the mean difference of two frames, 0–255 */
        const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
          let sum = 0
          for (let i = 0; i < a.length; i += 4)
            sum +=
              Math.abs(a[i]! - b[i]!) +
              Math.abs(a[i + 1]! - b[i + 1]!) +
              Math.abs(a[i + 2]! - b[i + 2]!)
          return sum / (a.length / 4) / 3
        }
        return {
          mime: await input.getMimeType(),
          duration: await input.computeDuration(),
          loop: diff(zero, one),
          half: diff(zero, half),
        }
      },
      { b64: readFileSync(path).toString('base64'), period: PERIOD },
    )
    expect(got.mime).toContain('video/mp4')
    expect(got.duration).toBeCloseTo(5, 0)
    // it moves, and one period on it is where it began (up to the encoder's loss)
    await test
      .info()
      .attach('differences', { body: JSON.stringify(got), contentType: 'application/json' })
    expect(got.half).toBeGreaterThan(2)
    expect(got.loop).toBeLessThan(got.half / 4)
  })
})
