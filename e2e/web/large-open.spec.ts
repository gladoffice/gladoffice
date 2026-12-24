// SPDX-License-Identifier: Apache-2.0
// Large files that open without holding the window (docs/spec/svg-editor.md, A large drawing
// opens in steps; image-editor.md, Off the page; viewers.md, 3D model): what opens is whole.
import { writeFile } from 'node:fs/promises'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import {
  closeActive,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
  saveDownload,
} from './helpers'

// the worker's script is held back through the page's routes
test.use({ serviceWorkers: 'block' })
test.slow()

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const SHAPES = 1500
const [W, H] = [400, 300]
/** an opaque ground, then see-through circles in one group */
const drawing =
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">` +
  `<rect id="ground" width="${W}" height="${H}" fill="#fff"/><g id="dots" opacity="0.9">` +
  Array.from(
    { length: SHAPES },
    (_, i) =>
      `<circle id="dot${i}" cx="${(i * 37) % W}" cy="${(i * 53) % H}" r="${3 + (i % 9)}" ` +
      `fill="hsl(${i % 360} 80% 50%)" fill-opacity="0.7"/>`,
  ).join('') +
  '</g></svg>'

/** a flat grid of `n` × `n` squares, two triangles each, over 1 MiB with its comment */
function gridObj(n: number): string {
  const lines = [`# ${'grid '.repeat(220_000)}`, 'o grid']
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) lines.push(`v ${x} ${y} 0`)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const at = y * (n + 1) + x + 1
      lines.push(`f ${at} ${at + 1} ${at + n + 2} ${at + n + 1}`)
    }
  return lines.join('\n')
}

/** an ASCII STL of `n` × `n` squares, over 1 MiB from 55 up */
function gridStl(n: number): string {
  const lines = ['solid grid']
  const facet = (...corners: [number, number][]) =>
    lines.push(
      '  facet normal 0.000000 0.000000 1.000000',
      '    outer loop',
      ...corners.map(([x, y]) => `      vertex ${x.toFixed(6)} ${y.toFixed(6)} 0.000000`),
      '    endloop',
      '  endfacet',
    )
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      facet([x, y], [x + 1, y], [x + 1, y + 1])
      facet([x, y], [x + 1, y + 1], [x, y + 1])
    }
  return [...lines, 'endsolid grid'].join('\n')
}

async function open(page: Page, testInfo: TestInfo, name: string, content: string | Buffer) {
  const path = testInfo.outputPath(name)
  await writeFile(path, content)
  await openFile(page, path)
}

test('a large SVG opens whole in the SVG Vector editor and as a picture', async ({
  page,
}, testInfo) => {
  test.skip(!featureSvg, featureSvgOff)
  await page.goto('/')
  await open(page, testInfo, 'dots.svg', drawing)
  const svg = await editor(page, 'svg')
  const layers = svg.locator('.artboard [data-node-id]')
  await expect(layers).toHaveCount(SHAPES + 2)
  const ids = await layers.evaluateAll((all) => all.map((e) => e.getAttribute('data-node-id')))
  expect(ids).toEqual(['ground', 'dots', ...Array.from({ length: SHAPES }, (_, i) => `dot${i}`)])

  await page.evaluate(() => localStorage.setItem('gladoffice.shell.openWith:svg', 'image'))
  await open(page, testInfo, 'picture.svg', drawing)
  await editor(page, 'image')
  const { bytes } = await saveDownload(page, testInfo, 'picture.png', 'png')
  // the pixels are those of the drawing drawn on a canvas by the browser
  const different = await page.evaluate(
    async ({ png, drawing, W, H }) => {
      const pixels = async (bytes: BlobPart, type: string) => {
        const image = new Image()
        image.src = URL.createObjectURL(new Blob([bytes], { type }))
        await image.decode()
        const context = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })!
        context.drawImage(image, 0, 0, W, H)
        return context.getImageData(0, 0, W, H).data
      }
      const saved = await pixels(new Uint8Array(png), 'image/png')
      const drawn = await pixels(drawing, 'image/svg+xml')
      return saved.filter((value, i) => value !== drawn[i]).length
    },
    { png: [...bytes], drawing, W, H },
  )
  expect(different).toBe(0)
})

test('large SVGs opened together, one closed while it loads, open whole', async ({
  page,
}, testInfo) => {
  test.skip(!featureSvg, featureSvgOff)
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  /** `groups` short groups of five squares */
  const many = (groups: number) =>
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">' +
    Array.from(
      { length: groups },
      (_, g) => `<g>${`<rect x="${g % 400}" y="${g % 300}" width="3" height="3"/>`.repeat(5)}</g>`,
    ).join('') +
    '</svg>'
  await page.goto('/')
  await open(page, testInfo, 'closed.svg', many(1200))
  await expect(page.locator('.tab')).toHaveCount(1)
  await closeActive(page)
  await expect(page.locator('.tab')).toHaveCount(0)
  await open(page, testInfo, 'first.svg', many(700))
  await expect(page.locator('.tab')).toHaveCount(1)
  await open(page, testInfo, 'second.svg', many(500))
  const layers = async () => (await editor(page, 'svg')).locator('.artboard [data-node-id]')
  await expect(await layers()).toHaveCount(500 * 6)
  await page.locator('.tab').first().click()
  await expect(await layers()).toHaveCount(700 * 6)
  await expect(page.locator('.tab')).toHaveCount(2)
  expect(errors).toEqual([])
})

test('an SVG nested as deep as the limit opens, a deeper one says why not', async ({
  page,
}, testInfo) => {
  test.skip(!featureSvg, featureSvgOff)
  /** the root and the shape are levels too */
  const nested = (groups: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30">${'<g>'.repeat(groups)}` +
    `<rect width="9" height="9"/>${'</g>'.repeat(groups)}</svg>`
  await page.goto('/')
  await open(page, testInfo, 'deep.svg', nested(498))
  const layers = (await editor(page, 'svg')).locator('.artboard [data-node-id]')
  await expect(layers).toHaveCount(499)
  await open(page, testInfo, 'deeper.svg', nested(2000))
  await expect(page.locator('.editor-panel:not([hidden]) .editor-error')).toContainText(
    'nested more than 500 levels deep',
  )
})

test('a large STL opens from the same worker', async ({ page }, testInfo) => {
  await page.goto('/')
  const worker = page.waitForEvent('worker', (w) => /obj\.worker/.test(w.url()))
  await open(page, testInfo, 'grid.stl', gridStl(60))
  await worker
  const model = await editor(page, 'model')
  await expect(model.locator('canvas')).toBeVisible()
  await expect(model.locator('[data-mv-triangles]')).toContainText('7,200')
})

test('a large OBJ opens from its worker', async ({ page }, testInfo) => {
  await page.goto('/')
  const worker = page.waitForEvent('worker', (w) => /obj\.worker/.test(w.url()))
  await open(page, testInfo, 'grid.obj', gridObj(40))
  const ended = (await worker).waitForEvent('close')
  const model = await editor(page, 'model')
  await expect(model.locator('canvas')).toBeVisible()
  await expect(model.locator('[data-mv-triangles]')).toContainText('3,200')
  await ended

  // bytes that are no OBJ say so, as a small file's do
  await open(page, testInfo, 'noise.obj', Buffer.alloc(1_200_000, 65))
  await expect(page.locator('.editor-panel:not([hidden]) .editor-error')).toContainText(
    'This model cannot be read',
  )
})

test('a tab closed while a large file opens leaves the next one to open', async ({
  page,
}, testInfo) => {
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let asked = () => {}
  const loading = new Promise<void>((resolve) => (asked = resolve))
  await page.route(/obj\.worker/, async (route) => {
    asked()
    await held
    await route.continue()
  })
  await page.goto('/')
  await open(page, testInfo, 'first.obj', gridObj(40))
  await loading
  await closeActive(page)
  await expect(page.locator('.tab')).toHaveCount(0)
  release()
  await open(page, testInfo, 'second.obj', gridObj(20))
  const model = await editor(page, 'model')
  await expect(model.locator('[data-mv-triangles]')).toContainText('800')
  await expect(page.locator('.tab')).toHaveCount(1)
  expect(errors).toEqual([])
})
