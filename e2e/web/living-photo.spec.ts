// SPDX-License-Identifier: Apache-2.0
// Living Photo in the browser (docs/spec/living-photo.md, 3 and 5): a living picture plays in
// present mode and loops seamlessly (its frame at 0 and at the period are one), and the
// exported MP4 draws it from the runtime: the frame at 0 and the frame one period later
// match, the frame half a period in does not. The photo is drawn in the page (a sky with a
// sun over a striped sea), small, with a 4 s period: SwiftShader draws slowly.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { presetLayers } from '../../packages/living-photo/src/plan'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ImageElement } from '../../packages/artboard/src/types'
import { dropFile, editor, fallbackFileApis, repoRoot } from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

const featureLiving = process.env.GLADOFFICE_FEATURE_LIVING !== 'off'
test.skip(!featureLiving, 'Living Photo is off (FEATURE_LIVING)')
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Living Photo is checked in Chromium (spec 3.2)')
})
test.setTimeout(240_000)

/** the loop's period, ms */
const PERIOD = 4000
const W = 640
const H = 360

/** a sunset drawn in the page: a JPEG data URL, or a PNG whose left half is see-through */
const photoUrl = (page: Page, cut = false) =>
  page.evaluate(
    ({ w, h, cut }) => {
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
      if (!cut) return c.toDataURL('image/jpeg', 0.9)
      g.clearRect(0, 0, w / 2, h)
      return c.toDataURL('image/png')
    },
    { w: W, h: H, cut },
  )

/** a one-page document whose picture fills the page and lives with a 4 s period */
function livingDoc(src: string, kind: 'deck' | 'design'): ArtboardDocument {
  const doc = createDocument({ name: 'Living', width: W, height: H })
  doc.kind = kind
  const picture: ImageElement = {
    ...createImage({ src, x: 0, y: 0, width: W, height: H }),
    id: 'sea',
    naturalAspect: W / H,
    // the sea at full strength: the moments of the loop differ well beyond the encoder's loss
    living: {
      v: 1,
      seed: 7,
      layers: presetLayers('sea').map((l) =>
        l.kind === 'water'
          ? { ...l, amount: 1, scale: 2 }
          : l.kind === 'push'
            ? { ...l, amount: 1 }
            : l,
      ),
      horizon: 0.55,
      sun: [0.62, 0.5],
    },
    animation: { effect: 'living-photo', trigger: 'loop', duration: PERIOD, delay: 0, order: 0 },
  }
  doc.pages[0]!.elements = [picture]
  // the video has a period and a bit: frame 0 and the frame one period in. A show stays on its
  // slide: it would end before a slow machine has taken the first screenshot
  if (kind === 'design') doc.pages[0]!.advanceAfter = PERIOD + 1000
  return doc
}

async function open(page: Page, kind: 'deck' | 'design', cut = false) {
  await fallbackFileApis(page)
  await page.goto('/')
  const doc = livingDoc(await photoUrl(page, cut), kind)
  await dropFile(page, 'Living.glad', gladBytes(doc), GLAD_MIME)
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
  // it plays: the canvas changes by itself
  const first = await box.screenshot()
  await expect.poll(async () => (await box.screenshot()).equals(first)).toBe(false)
  /** the box's canvas read back at 64 × 36 */
  const read = (ms: number) =>
    box.evaluate((node, ms) => {
      // the runtime's clock held `ms` into the loop (its delay is minus the ms it started in)
      for (const a of node.getAnimations({ subtree: true })) {
        a.pause()
        a.currentTime = Number(a.effect?.getTiming().delay ?? 0) + ms
      }
      const c = node.querySelector('canvas')
      if (!c) return null
      // every pixel averaged into 64 × 36 cells (the grain averages out)
      const W = 640
      const H = 360
      const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      g.canvas.width = W
      g.canvas.height = H
      g.drawImage(c, 0, 0, W, H)
      const px = g.getImageData(0, 0, W, H).data
      const out: number[] = []
      for (let y = 0; y < 36; y++)
        for (let x = 0; x < 64; x++) {
          const sum = [0, 0, 0]
          for (let dy = 0; dy < 10; dy++)
            for (let dx = 0; dx < 10; dx++) {
              const i = ((y * 10 + dy) * W + x * 10 + dx) * 4
              for (let k = 0; k < 3; k++) sum[k]! += px[i + k]!
            }
          out.push(sum[0]! / 100, sum[1]! / 100, sum[2]! / 100, 255)
        }
      return out
    }, ms)
  /** the canvas once it shows the moment `ms` (the same pixels twice) */
  const at = async (ms: number) => {
    let last = await read(ms)
    for (let i = 0; i < 20; i++) {
      await page.waitForTimeout(250)
      const now = await read(ms)
      if (now && last && diff(now, last) === 0) return now
      last = now
    }
    throw new Error(`the living picture did not settle at ${ms} ms`)
  }
  const start = await at(0)
  const half = await at(PERIOD / 2)
  const end = await at(PERIOD)
  expect(diff(start, end)).toBeLessThan(2)
  expect(diff(half, end)).toBeGreaterThan(2 + diff(start, end))
})

test('a see-through photo stays see-through, live and still', async ({ page }) => {
  const frame = await open(page, 'deck', true)
  /** the alpha in the middle of the left and of the right half */
  const alphas = (at: Locator) =>
    at.evaluate((node) => {
      const g = document.createElement('canvas').getContext('2d')!
      g.canvas.width = 100
      g.canvas.height = 100
      g.drawImage(node as HTMLCanvasElement | HTMLImageElement, 0, 0, 100, 100)
      return [25, 75].map((x) => g.getImageData(x, 50, 1, 1).data[3])
    })
  const still = frame
    .locator('[data-artboard-page]:not([data-page-thumb] *) [data-el-id="sea"] [data-living] img')
    .first()
  await expect(still).toBeAttached({ timeout: 60_000 })
  await expect.poll(() => alphas(still)).toEqual([0, 255])
  await frame.getByRole('button', { name: 'Present', exact: true }).first().click()
  const canvas = frame.locator('.artboard-tr [data-el-id="sea"] canvas[data-living-photo]').first()
  await expect(canvas).toBeAttached({ timeout: 60_000 })
  await expect.poll(() => alphas(canvas)).toEqual([0, 255])
})

/** the mean difference of two RGBA pixel lists, 0–255 */
function diff(a: number[], b: number[]): number {
  let sum = 0
  for (let i = 0; i < a.length; i += 4)
    for (let k = 0; k < 3; k++) sum += Math.abs(a[i + k]! - b[i + k]!)
  return sum / (a.length / 4) / 3
}

/** Mediabunny's browser bundle, put into the test page to read the export back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

test.describe('read back in the page', () => {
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
        let width = 0
        const at = async (s: number) => {
          const canvas = (await sink.getCanvas(s + 1 / 60))!.canvas as HTMLCanvasElement
          width = canvas.width
          const g = canvas.getContext('2d')!
          return g.getImageData(0, 0, canvas.width, canvas.height).data
        }
        const [zero, half, one] = [await at(0), await at(period / 2000), await at(period / 1000)]
        /**
         * the mean difference of two frames, 0–255, over 16 px cells: the encoder's loss is
         * fine detail, a frame from another moment differs in its cells too
         */
        const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray, w: number) => {
          const h = a.length / 4 / w
          let sum = 0
          let n = 0
          for (let y = 0; y + 16 <= h; y += 16)
            for (let x = 0; x + 16 <= w; x += 16) {
              const c = [0, 0, 0]
              for (let dy = 0; dy < 16; dy++)
                for (let dx = 0; dx < 16; dx++) {
                  const i = ((y + dy) * w + x + dx) * 4
                  for (let k = 0; k < 3; k++) c[k]! += a[i + k]! - b[i + k]!
                }
              sum += (Math.abs(c[0]!) + Math.abs(c[1]!) + Math.abs(c[2]!)) / 256 / 3
              n++
            }
          return sum / n
        }
        return {
          mime: await input.getMimeType(),
          duration: await input.computeDuration(),
          loop: diff(zero, one, width),
          half: diff(zero, half, width),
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
