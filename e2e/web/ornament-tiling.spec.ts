// SPDX-License-Identifier: Apache-2.0
// An edge ornament as stylepick's engine writes it (docs/spec/stylepick.md 5.8.6: an SVG
// data-URL picture that repeats one piece along the band) draws the same on the canvas, in
// the SVG export and in the PNG export (docs/spec/editors.md, Changing design items). Compared in
// device pixels, so WebKit's Desktop Safari (pixel ratio 2) checks what a Retina screen shows.
import { expect, test, type FrameLocator, type Page, type TestInfo } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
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
 * A PNG's pixels, decoded by the browser and cut to `width` × `height` from `at` (in the
 * PNG's own pixels; a screenshot of a box at a fractional position starts before it).
 */
async function pixels(
  page: Page,
  png: Buffer,
  width: number,
  height: number,
  at = { x: 0, y: 0 },
): Promise<Pixels> {
  const data = await page.evaluate(
    async ({ base64, width, height, at }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      if (bitmap.width < at.x + width || bitmap.height < at.y + height)
        throw new Error(
          `${bitmap.width}×${bitmap.height} has no ${width}×${height} at ${at.x},${at.y}`,
        )
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, -at.x, -at.y)
      // as base64: a plain array of millions of numbers is slow to hand back
      const raw = context.getImageData(0, 0, width, height).data
      let binary = ''
      for (let i = 0; i < raw.length; i += 0x8000)
        binary += String.fromCharCode(...raw.subarray(i, i + 0x8000))
      return btoa(binary)
    },
    { base64: png.toString('base64'), width, height, at },
  )
  return { width, height, data: Buffer.from(data, 'base64') }
}

/**
 * How two renderings of the same page differ: the share of pixels whose channels differ by
 * more than `tolerance` from every pixel within `reach` pixels of it in the other rendering
 * (the canvas may place a page at a fractional pixel, and the browser snaps its pictures
 * to whole device pixels, which moves edges by up to half a pixel either way), and the
 * share that is ink (not the page's ground, its top right pixel) in either, which shows
 * the bands are there.
 */
function compare(a: Pixels, b: Pixels, tolerance = 48, reach = 1) {
  expect([b.width, b.height]).toEqual([a.width, a.height])
  const { width, height } = a
  const ground = (width - 1) * 4
  const near = (x: number, y: number, other: Pixels, i: number) => {
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++) {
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

async function exportAs(
  page: Page,
  frame: FrameLocator,
  testInfo: TestInfo,
  format: string,
  quality = 1,
) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle(`Export as ${format}`).click()
  const scale = dialog.getByRole('button', { name: `${quality}x`, exact: true })
  if (await scale.isVisible()) await scale.click()
  const next = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  await expect(dialog).toBeHidden()
  return readFile(path)
}

/** an SVG drawn by the browser at its own size (a screenshot in device pixels) */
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

/**
 * The page drawn three ways at the browser's device pixel ratio: the canvas at 100 %, the
 * PNG export at the same quality and the SVG export drawn by the browser; and where the
 * canvas put the page, in device pixels.
 */
async function renderings(page: Page, testInfo: TestInfo, doc: ArtboardDocument) {
  const { width, height } = doc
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
  const sheet = frame.locator('.artboard-viewport [data-artboard-page]').first()
  await expect(sheet).toBeVisible()
  await frame.locator('[title="Reset zoom to 100%"]').click()
  await expect
    .poll(() => sheet.evaluate((el) => Math.round(el.getBoundingClientRect().width)))
    .toBe(width)
  // every picture decoded
  await sheet.evaluate((el) =>
    Promise.all([...el.querySelectorAll('img')].map((img) => img.decode().catch(() => {}))),
  )
  await frame
    .locator('body')
    .evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.mouse.move(0, 0)
  const dpr = await page.evaluate(() => window.devicePixelRatio)
  const [w, h] = [width * dpr, height * dpr]
  // the page may sit at a fractional CSS pixel (1080 × 1080 at y = 419.84): shoot the
  // whole CSS pixels around it and cut from where it starts, in device pixels
  await sheet.scrollIntoViewIfNeeded()
  const box = (await sheet.boundingBox())!
  const clip = {
    x: Math.floor(box.x),
    y: Math.floor(box.y),
    width: Math.ceil(box.x + box.width) - Math.floor(box.x),
    height: Math.ceil(box.y + box.height) - Math.floor(box.y),
  }
  const at = { x: Math.round((box.x - clip.x) * dpr), y: Math.round((box.y - clip.y) * dpr) }
  const shots = {
    canvas: await page.screenshot({ clip }),
    png: await exportAs(page, frame, testInfo, 'PNG', dpr),
    svg: await drawSvg(page, await exportAs(page, frame, testInfo, 'SVG'), width, height),
  }
  for (const [name, body] of Object.entries(shots)) {
    const path = testInfo.outputPath(`${name}-shot.png`)
    await writeFile(path, body)
    await testInfo.attach(name, { path, contentType: 'image/png' })
  }
  return {
    origin: { x: box.x * dpr, y: box.y * dpr },
    canvas: await pixels(page, shots.canvas, w, h, at),
    png: await pixels(page, shots.png, w, h),
    svg: await pixels(page, shots.svg, w, h),
  }
}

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
      expect(decodeURIComponent((lying as { src: string }).src)).toContain('id="edge"')
      const { canvas, png, svg } = await renderings(page, testInfo, doc)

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

for (const piece of ['fret', 'chevron']) {
  test(`an edge ${piece} on the canvas is as sharp as in the PNG export`, async ({
    page,
    browserName,
  }, testInfo) => {
    // Known WebKit failure: the engine fills the band with a <pattern>, and WebKit rasterises
    // a pattern's tile once per picture and size and reuses it at every scale, here the page
    // thumbnail's (96 × 2 px for the 1920 × 36 band), so the canvas shows it blown up. Fixed
    // when stylepick repeats the piece with <use> instead (TODO.md); then drop this line.
    test.fail(browserName === 'webkit', 'stylepick edges are a <pattern> (TODO.md)')
    const { origin, canvas, png } = await renderings(page, testInfo, edgeDoc(1920, 1080, piece))
    // at a whole device pixel the canvas draws exactly what the export draws, so compare
    // pixel for pixel (measured: 0 in Chromium and Firefox; WebKit 0.02–0.06 of the ink with
    // the <pattern>, 0.0001–0.0012 with <use>, as between its own PNG and SVG exports)
    expect([origin.x % 1, origin.y % 1]).toEqual([0, 0])
    const exact = compare(canvas, png, 48, 0)
    testInfo.annotations.push({ type: 'sharpness', description: JSON.stringify(exact) })
    expect(exact.ink).toBeGreaterThan(0.003)
    expect(exact.differOfInk).toBeLessThan(0.005)
  })
}
