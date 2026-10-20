// SPDX-License-Identifier: Apache-2.0
// An edge ornament as stylepick's engine writes it (docs/spec/stylepick.md 5.8.6: an SVG
// data-URL picture whose <pattern> repeats one piece along a <rect>) draws the same on the
// canvas, in the SVG export and in the PNG export (docs/spec/editors.md, Applying a style).
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { ArtboardDocument, CanvasElement } from '../../packages/artboard/src/types'
import { createDocument, createShape } from '../../packages/artboard/src/utils/factory'
import { resolveStyle, restyle } from '../../packages/stylepick/src/engine/resolve'
import { dropFile, editor, fallbackFileApis } from './helpers'

// a page at 100 % must fit the canvas
test.use({ viewport: { width: 2600, height: 1500 } })

/** two edge bands (one lying, one standing) on a page, in a style whose edge is `piece` */
function edgeDoc(width: number, height: number, piece: string): ArtboardDocument {
  const doc = createDocument({ width, height, name: 'Edges' })
  const band = (id: string, x: number, y: number, w: number, h: number) =>
    ({
      ...createShape({ id, x, y, width: w, height: h }),
      deco: 'ornament',
      ornamentKind: 'edge',
    }) as CanvasElement
  doc.pages[0]!.background = '#ffffff'
  doc.pages[0]!.elements = [
    band('lying', 0, height - 90, width, 36),
    band('standing', 40, 60, 28, height - 240),
  ]
  // the style's own edge piece, its colours and no texture: only the bands differ from paper
  return restyle(doc, resolveStyle('woodcut', { ornaments: piece, texture: 'none' })).doc
}

interface Pixels {
  width: number
  height: number
  data: Uint8Array
}

/**
 * A PNG's pixels, decoded by the browser and cut to `width` × `height` from the top left (a
 * screenshot of a box at a fractional position may have one more row).
 */
async function pixels(page: Page, png: Buffer, width: number, height: number): Promise<Pixels> {
  const data = await page.evaluate(
    async ({ base64, width, height }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      if (Math.abs(bitmap.width - width) > 1 || Math.abs(bitmap.height - height) > 1)
        throw new Error(`${bitmap.width}×${bitmap.height} is not ${width}×${height}`)
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      // as base64: a plain array of millions of numbers is slow to hand back
      const raw = context.getImageData(0, 0, width, height).data
      let binary = ''
      for (let i = 0; i < raw.length; i += 0x8000)
        binary += String.fromCharCode(...raw.subarray(i, i + 0x8000))
      return btoa(binary)
    },
    { base64: png.toString('base64'), width, height },
  )
  return { width, height, data: Buffer.from(data, 'base64') }
}

/**
 * How two renderings of the same page differ: the share of pixels whose channels differ by
 * more than `tolerance` from every pixel within one pixel of it in the other rendering
 * (the canvas may place a page at a fractional pixel, which moves anti-aliased edges by
 * less than a pixel), and the share that is ink (not the page's ground, its top right
 * pixel) in either, which shows the bands are there.
 */
function compare(a: Pixels, b: Pixels, tolerance = 48) {
  expect([b.width, b.height]).toEqual([a.width, a.height])
  const { width, height } = a
  const ground = (width - 1) * 4
  const near = (x: number, y: number, other: Pixels, i: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const j = (ny * width + nx) * 4
        let most = 0
        for (let c = 0; c < 3; c++)
          most = Math.max(most, Math.abs(a.data[i + c]! - other.data[j + c]!))
        if (most <= tolerance) return true
      }
    return false
  }
  let differ = 0
  let ink = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      let inked = false
      for (let c = 0; c < 3; c++)
        inked ||=
          Math.abs(a.data[i + c]! - a.data[ground + c]!) > tolerance ||
          Math.abs(b.data[i + c]! - a.data[ground + c]!) > tolerance
      if (inked) ink++
      if (inked && !near(x, y, b, i)) differ++
    }
  const total = width * height
  return { differ: differ / total, ink: ink / total, differOfInk: differ / Math.max(1, ink) }
}

async function exportAs(page: Page, frame: FrameLocator, testInfo: TestInfo, format: string) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${format}`).click()
  const scale = dialog.getByRole('button', { name: '1x', exact: true })
  if (await scale.isVisible()) await scale.click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  await expect(dialog).toBeHidden()
  return readFile(path)
}

/** an SVG drawn by the browser at its own size */
async function drawSvg(page: Page, svg: Buffer, width: number, height: number) {
  const other = await page.context().newPage()
  await other.setViewportSize({ width, height })
  await other.setContent(
    `<body style="margin:0;background:#fff"><img id="svg" width="${width}" height="${height}" src="data:image/svg+xml;base64,${svg.toString('base64')}"></body>`,
  )
  await other.locator('#svg').evaluate((img: HTMLImageElement) => img.decode())
  const shot = await other.locator('#svg').screenshot()
  await other.close()
  return shot
}

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
  await page.goto('/')
})

for (const [width, height] of [
  [1920, 1080],
  [1080, 1080],
] as const) {
  for (const piece of ['fret', 'chevron']) {
    test(`an edge ${piece} tiles alike on the canvas and in SVG and PNG exports at ${width}×${height}`, async ({
      page,
    }, testInfo) => {
      const doc = edgeDoc(width, height, piece)
      const lying = doc.pages[0]!.elements[0]!
      expect(lying.type).toBe('image')
      expect(decodeURIComponent((lying as { src: string }).src)).toContain('<pattern id="edge"')
      await dropFile(
        page,
        'Edges.glad',
        Buffer.from(JSON.stringify(doc)),
        'application/vnd.gladoffice+json',
      )
      const frame = await editor(page, 'design')
      // close side panels, then 100 %
      const close = frame.getByRole('button', { name: /^Close/ }).first()
      if (await close.isVisible()) await close.click()
      await frame.locator('[title="Reset zoom to 100%"]').click()
      const sheet = frame.locator('.artboard-viewport [data-artboard-page]').first()
      await expect(sheet).toBeVisible()
      await expect
        .poll(() => sheet.evaluate((el) => Math.round(el.getBoundingClientRect().width)))
        .toBe(width)
      // every picture decoded
      await sheet.evaluate((el) =>
        Promise.all([...el.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))),
      )
      await frame
        .locator('body')
        .evaluate(
          () => document.activeElement instanceof HTMLElement && document.activeElement.blur(),
        )
      await page.mouse.move(0, 0)
      const canvas = await pixels(page, await sheet.screenshot(), width, height)
      const png = await pixels(page, await exportAs(page, frame, testInfo, 'PNG'), width, height)
      const svgFile = await exportAs(page, frame, testInfo, 'SVG')
      const svg = await pixels(page, await drawSvg(page, svgFile, width, height), width, height)

      const pngVsSvg = compare(png, svg)
      const canvasVsSvg = compare(canvas, svg)
      const canvasVsPng = compare(canvas, png)
      testInfo.annotations.push({
        type: 'tiling',
        description: JSON.stringify({ pngVsSvg, canvasVsSvg, canvasVsPng }),
      })
      // the bands are drawn (a few per cent of the page is ink) …
      expect(pngVsSvg.ink).toBeGreaterThan(0.003)
      // … and alike: under 5 % of the ink and 0.2 % of the page differs beyond anti-aliasing
      for (const result of [pngVsSvg, canvasVsSvg, canvasVsPng]) {
        expect(result.differOfInk).toBeLessThan(0.05)
        expect(result.differ).toBeLessThan(0.002)
      }
    })
  }
}
