// SPDX-License-Identifier: Apache-2.0
// A map in a video (docs/spec/map-element.md, 6): Insert › Map, two places and a route from
// the map's panel, then the MP4: the route is not drawn early in the scene and is late. The
// map's data comes from the build's own geo folder (the geo pack, fetched).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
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
test.skip(
  !existsSync(join(repoRoot, 'packages/geo/files/countries.json')),
  'the geo pack is not fetched',
)

const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)
test.use({ bypassCSP: true })
test.setTimeout(240_000)

test('a map inserted in a video draws its route and exports an MP4', async ({
  page,
  browserName,
}, testInfo) => {
  const doc = createDocument({ name: 'Trip', width: 1920, height: 1080 })
  doc.kind = 'video'
  doc.pages[0]!.advanceAfter = 4000
  doc.pages[0]!.elements = [
    createShape({ id: 'back', x: 0, y: 0, width: 1920, height: 1080, fill: '#ffffff' }),
  ]
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Trip.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')

  await frame.getByRole('button', { name: 'Elements', exact: true }).first().click()
  await frame.locator('[data-insert-map]').click()
  const open = frame.locator('[data-map-controls]')
  await expect(open).toBeVisible({ timeout: 30_000 })
  await open.click()
  const panel = frame.locator('[data-map-panel]')
  for (const name of ['Paris', 'New York']) {
    await panel.locator('[data-map-place-input]').fill(name)
    await panel.locator('[data-map-place-input]').press('Enter')
    await expect(panel.locator(`[data-map-place="${name}"]`)).toBeVisible()
  }
  await panel.locator('[data-map-to]').click()
  await frame.getByRole('option', { name: 'New York' }).click()
  await panel.locator('[data-map-add-route]').click()
  await expect(panel.locator('[data-map-route]')).toHaveText(/Paris → New York/)
  await page.keyboard.press('Escape')
  await frame
    .locator('.artboard-viewport')
    .screenshot({ path: testInfo.outputPath('map-in-video.png') })

  // Playwright's WebKit cannot decode the video back: the export is checked elsewhere
  if (browserName === 'webkit') return

  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export (design|video)/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as Video').click()
  for (const label of ['MP4', '720p', '30 fps'])
    await dialog.getByRole('button', { name: label, exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 170_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath('map-in-video.mp4')
  await download.saveAs(path)

  // the route's colour (the Office theme's accent2) early and late in the scene
  await page.addScriptTag({ content: MEDIABUNNY })
  const got = await page.evaluate(
    async ({ b64 }) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const bin = atob(b64)
      const data = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const sink = new mb.CanvasSink((await input.getPrimaryVideoTrack())!)
      const orange = async (t: number) => {
        const canvas = (await sink.getCanvas(t))!.canvas as HTMLCanvasElement
        const px = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
        let n = 0
        for (let i = 0; i < px.length; i += 4)
          if (px[i]! > 200 && px[i + 1]! > 90 && px[i + 1]! < 160 && px[i + 2]! < 90) n++
        return n
      }
      return { early: await orange(0.1), late: await orange(3.9) }
    },
    { b64: readFileSync(path).toString('base64') },
  )
  // the markers and the drawn route are orange at the end; at the start nothing is yet
  expect(got.late).toBeGreaterThan(400)
  expect(got.early).toBeLessThan(got.late / 4)
})
