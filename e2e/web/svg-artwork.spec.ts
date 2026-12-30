// SPDX-License-Identifier: Apache-2.0
// SVG artwork in Design (docs/spec/svg-editor.md, Artwork in Design and Video): a drawing
// saved by the SVG editor is dropped on a design's canvas and plays there, and its video
// export draws it at its clock for every frame; an .svg and a Lottie .json dropped or
// pasted on the canvas become pictures; text in a placed SVG exports to PNG in its font;
// Edit in the SVG Vector editor opens a placed drawing in a linked SVG editor tab whose Save puts it back.
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  expect,
  test,
  type Frame,
  type FrameLocator,
  type Page,
  type TestInfo,
} from '@playwright/test'
import type { Project, SceneNode } from '../../apps/svg/src/model/types'
import { frameCount, planVideo } from '../../packages/artboard/src/export/video/plan'
import type { ArtboardDocument } from '../../packages/artboard/src/types'
import { createDocument, createImage } from '../../packages/artboard/src/utils/factory'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureSvg,
  featureSvgOff,
  openFile,
  repoRoot,
  saveDownload,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(240_000)

/** Mediabunny's browser bundle, put into the test page to read the video back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

// the test page reads the video back with Mediabunny's bundle, put in as an inline script
test.use({ bypassCSP: true })

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

const BLUE = '#1030e0'
const WHITE = '#ffffff'

const box: SceneNode = {
  id: 'box',
  name: 'box',
  visible: true,
  locked: false,
  opacity: 1,
  transform: { x: 10, y: 30, rotation: 0, scaleX: 1, scaleY: 1, anchorX: 15, anchorY: 15 },
  fill: { kind: 'solid', color: BLUE },
  stroke: null,
  type: 'rect',
  width: 30,
  height: 30,
  rx: 0,
}

/**
 * A 16:9 drawing whose box moves from x = 10 to x = 120 in one second, then starts over:
 * at 0 ms it covers x 10–40, at 500 ms x 65–95.
 */
const project: Project = {
  schema: 1,
  id: 'svg-artwork-fixture',
  name: 'mover',
  width: 160,
  height: 90,
  background: WHITE,
  fps: 30,
  duration: 1000,
  nodes: { box },
  rootIds: ['box'],
  tracks: [
    {
      id: 'box-x',
      nodeId: 'box',
      property: 'x',
      keyframes: [
        { id: 'x0', time: 0, value: 10, easing: { kind: 'linear' } },
        { id: 'x1', time: 1000, value: 120, easing: { kind: 'linear' } },
      ],
    },
  ],
}

/**
 * The project as the SVG editor's metadata alone. Without the artwork hash the metadata is
 * trusted (docs/spec/svg-editor.md, File format), so the editor opens the project and its
 * own save writes the animated artwork.
 */
const metadataOnly = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" viewBox="0 0 160 90">' +
    '<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">' +
    JSON.stringify({ format: 'glad-svg', ...project }) +
    '</gladoffice:svg></metadata>' +
    `<rect x="10" y="30" width="30" height="30" fill="${BLUE}"/></svg>`,
)

/** a red square fading out over a second, as a Lottie file (200 × 100) */
const LOTTIE = {
  v: '5.7.0',
  fr: 30,
  ip: 0,
  op: 30,
  w: 200,
  h: 100,
  layers: [
    {
      ty: 4,
      ind: 1,
      ip: 0,
      op: 30,
      st: 0,
      ks: {
        o: {
          a: 1,
          k: [
            { t: 0, s: [100], i: { x: [1], y: [1] }, o: { x: [0], y: [0] } },
            { t: 30, s: [0] },
          ],
        },
        p: { a: 0, k: [100, 50, 0] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
        r: { a: 0, k: 0 },
      },
      shapes: [
        { ty: 'rc', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [50, 50] }, r: { a: 0, k: 0 } },
        { ty: 'fl', c: { a: 0, k: [1, 0, 0, 1] }, o: { a: 0, k: 100 } },
      ],
    },
  ],
}

const svgDataUrl = (bytes: Buffer) => `data:image/svg+xml;base64,${bytes.toString('base64')}`

/** the markup of a picture's SVG data URL */
function svgOf(src: string): string {
  const m = /^data:image\/svg\+xml(?:;[^,;]*)*?(;base64)?,/.exec(src)
  expect(m, src.slice(0, 40)).not.toBeNull()
  const body = src.slice(m![0].length)
  return m![1] ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body)
}

/** opens `doc` from a dropped .glad file; the design's frame and its inner Frame */
async function openDesign(page: Page, doc: ArtboardDocument, name: string) {
  await dropFile(page, `${name}.glad`, gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, 'design')
  const iframe = page.locator('iframe[data-editor-kind="design"]').last()
  const inner = (await (await iframe.elementHandle())!.contentFrame())!
  return { frame, inner }
}

/** a blank 1920 × 1080 design */
const blankDesign = (page: Page) =>
  openDesign(page, createDocument({ name: 'Artwork', width: 1920, height: 1080 }), 'Artwork')

/** the pictures on the editing canvas */
const pictures = (frame: FrameLocator) =>
  frame.locator('.artboard-viewport [data-el-type="image"]:not([data-page-thumb] *)')

type Dropped = { name: string; type: string; bytes: Buffer }

/** drops files on the middle of the canvas, as from the desktop */
async function dropOnCanvas(inner: Frame, files: Dropped[]) {
  const transfer = await inner.evaluateHandle(
    (list) => {
      const data = new DataTransfer()
      for (const f of list)
        data.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }))
      return data
    },
    files.map((f) => ({ name: f.name, type: f.type, bytes: [...f.bytes] })),
  )
  const viewport = inner.locator('.artboard-viewport')
  const box = (await viewport.boundingBox())!
  await viewport.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: box.width / 2,
    clientY: box.height / 2,
  })
  await transfer.dispose()
}

/** pastes files on the canvas; whether the editor took the paste */
async function pasteOnCanvas(inner: Frame, files: Dropped[]) {
  return inner.locator('body').evaluate(
    (_, list) => {
      const data = new DataTransfer()
      for (const f of list)
        data.items.add(new File([new Uint8Array(f.bytes)], f.name, { type: f.type }))
      const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
      // set directly: Firefox ignores `clipboardData` in the event's init and gives a
      // synthetic paste an empty one (a real paste carries the system clipboard)
      Object.defineProperty(e, 'clipboardData', { value: data })
      ;(document.activeElement ?? document.body).dispatchEvent(e)
      return e.defaultPrevented
    },
    files.map((f) => ({ name: f.name, type: f.type, bytes: [...f.bytes] })),
  )
}

/** the width over the height of the nth picture on the canvas */
async function shownAspect(frame: FrameLocator, n: number) {
  const rect = (await pictures(frame).nth(n).boundingBox())!
  return rect.width / rect.height
}

/** the file the SVG editor saves for `metadataOnly`: opened in it, then Save As */
async function saveInSvgEditor(page: Page, testInfo: TestInfo) {
  await page.addInitScript(() => localStorage.setItem('gladoffice.shell.openWith:svg', 'svg'))
  await page.goto('/')
  const path = testInfo.outputPath('mover-source.svg')
  await writeFile(path, metadataOnly)
  await openFile(page, path)
  const svg = await editor(page, 'svg')
  await expect(svg.getByRole('img', { name: /artboard/ })).toBeVisible()
  // an unedited file saves its own bytes (File format); a harmless edit, a layer rename,
  // makes the editor write its animated artwork; the inspector opens on Properties
  await svg.getByRole('tab', { name: 'Layers' }).click()
  await svg.locator('.layer-row', { hasText: 'box' }).dblclick()
  const name = svg.getByRole('textbox', { name: 'Layer name' })
  await name.fill('moving box')
  await name.press('Enter')
  await expect(svg.locator('.layer-row', { hasText: 'moving box' })).toBeVisible()
  const saved = await saveDownload(page, testInfo, 'mover.svg')
  return saved.bytes
}

type Rgb = [number, number, number]
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
const near = (got: number[], want: Rgb, tolerance = 40) =>
  expect(Math.max(...got.map((v, i) => Math.abs(v - want[i]!)))).toBeLessThan(tolerance)

/** the video read back in the browser: Mediabunny demuxes, WebCodecs decodes */
async function readBack(
  page: Page,
  bytes: Buffer,
  probes: { t: number; at: [number, number][] }[],
) {
  await page.addScriptTag({ content: MEDIABUNNY })
  return page.evaluate(
    async ({ b64, probes }) => {
      const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
      const bin = atob(b64)
      const data = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
      const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
      const track = (await input.getPrimaryVideoTrack())!
      const stats = await track.computePacketStats()
      const sink = new mb.CanvasSink(track)
      const pixels: [number, number, number][][] = []
      for (const probe of probes) {
        const wrapped = await sink.getCanvas(probe.t / 1000)
        const canvas = wrapped!.canvas as HTMLCanvasElement
        const ctx = canvas.getContext('2d')!
        pixels.push(
          probe.at.map(([x, y]) => {
            // a 5 × 5 average: compression noise stays out
            const d = ctx.getImageData(Math.round(x) - 2, Math.round(y) - 2, 5, 5).data
            const sum = [0, 0, 0]
            for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += d[i + c]!
            return sum.map((v) => v / 25) as [number, number, number]
          }),
        )
      }
      return {
        duration: await input.computeDuration(),
        frames: stats.packetCount,
        width: track.displayWidth,
        height: track.displayHeight,
        pixels,
      }
    },
    { b64: bytes.toString('base64'), probes },
  )
}

/** the design's 3 s video (WebM, 720p, 30 fps), exported from its dialog; the file's path */
async function exportVideo(page: Page, doc: ArtboardDocument, testInfo: TestInfo) {
  const video = await openDesign(page, doc, 'Artwork video')
  await video.frame.locator('.gladoffice-file-menu-trigger').click()
  await video.frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = video.frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as Video').click()
  for (const label of ['WebM', '720p', '30 fps', '3 s'])
    await dialog.getByRole('button', { name: label, exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 200_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  // an SVG editor picture plays in the video: no "shown still" notice
  await expect(video.frame.locator('.app-toast', { hasText: 'shown still' })).toHaveCount(0)
  return path
}

test('an animated SVG from the SVG editor plays in a design and moves in its video export', async ({
  page,
  browserName,
}, testInfo) => {
  // the SVG editor's own save: the animated artwork with the project in its metadata
  const saved = await saveInSvgEditor(page, testInfo)
  const markup = saved.toString('utf8')
  expect(markup).toContain('@keyframes')
  expect(markup).toMatch(/<metadata>\s*<gladoffice:svg [^>]+>\s*\{\s*"format": "glad-svg"/)

  // dropped on a design's canvas: a picture of its own bytes, at its aspect
  const { frame, inner } = await blankDesign(page)
  await dropOnCanvas(inner, [{ name: 'mover.svg', type: 'image/svg+xml', bytes: saved }])
  await expect(pictures(frame)).toHaveCount(1)
  const img = pictures(frame).first().locator('img').first()
  await expect(img).toHaveAttribute('src', svgDataUrl(saved))
  expect(Math.abs((await shownAspect(frame, 0)) - 160 / 90)).toBeLessThan(0.03)
  // it plays: the browser runs the file's animation in the canvas's <img>
  await expect(img).toHaveJSProperty('complete', true)
  const first = await img.screenshot()
  await expect.poll(async () => (await img.screenshot()).equals(first)).toBe(false)

  // Playwright's WebKit exports the video but cannot decode its frames with WebCodecs for
  // the checks below (docs/spec/editors/design-animation.md, Video and animated GIF export › Browsers)
  if (browserName === 'webkit') return

  // a design whose one page is the artwork, exported to video
  const doc = createDocument({ name: 'Artwork video', width: 1920, height: 1080 })
  doc.pages[0]!.elements = [
    createImage({
      id: 'artwork',
      src: svgDataUrl(saved),
      naturalAspect: 160 / 90,
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
    }),
  ]
  const path = await exportVideo(page, doc, testInfo)

  // 720p: the 160 × 90 drawing at 8 times its size. Its clock starts with the page and
  // loops every second; each probe is in the middle of the frame drawn at that moment.
  const s = 720 / 90
  const left: [number, number] = [25 * s, 45 * s]
  const right: [number, number] = [80 * s, 45 * s]
  const mid = 500 / 30
  const got = await readBack(page, readFileSync(path), [
    { t: 0 + mid, at: [left, right] },
    { t: 500 + mid, at: [left, right] },
    { t: 1500 + mid, at: [left, right] },
  ])
  const plan = planVideo(doc, { pages: [0], perPage: 3000 })
  expect([got.width, got.height]).toEqual([1280, 720])
  expect(got.frames).toBe(frameCount(plan, 30))
  // at 0 ms the box is on the left
  near(got.pixels[0]![0]!, hex(BLUE))
  near(got.pixels[0]![1]!, hex(WHITE))
  // at 500 ms it has moved right: the artwork is not frozen
  near(got.pixels[1]![0]!, hex(WHITE))
  near(got.pixels[1]![1]!, hex(BLUE))
  // at 1500 ms the loop is at 500 ms again
  near(got.pixels[2]![0]!, hex(WHITE))
  near(got.pixels[2]![1]!, hex(BLUE))
})

test('an animated SVG in a stretched box keeps its shape in the video, as on the canvas', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName === 'webkit', 'its WebCodecs cannot decode the exported frames')
  const GREEN = '#20c040'
  const saved = await saveInSvgEditor(page, testInfo)
  const doc = createDocument({ name: 'Artwork box', width: 1920, height: 1080 })
  doc.pages[0]!.background = GREEN
  // a 16:9 drawing in a square box: fitted across it, the page above and below
  doc.pages[0]!.elements = [
    createImage({
      id: 'artwork',
      src: svgDataUrl(saved),
      naturalAspect: 160 / 90,
      stretch: { l: 0, t: 0, r: 0, b: 0 },
      x: 0,
      y: 0,
      width: 1080,
      height: 1080,
    }),
  ]
  const path = await exportVideo(page, doc, testInfo)
  // 720p: the drawing covers x 0–720 and y 157–562, its box x 45–180 at 0 ms
  const got = await readBack(page, readFileSync(path), [
    {
      t: 500 / 30,
      at: [
        [360, 60],
        [360, 660],
        [360, 200],
        [112, 360],
      ],
    },
  ])
  const [above, below, ground, box] = got.pixels[0]!
  near(above!, hex(GREEN))
  near(below!, hex(GREEN))
  near(ground!, hex(WHITE))
  near(box!, hex(BLUE))
})

test('a Lottie file dropped on the canvas becomes an animated svg picture', async ({ page }) => {
  await page.goto('/')
  const { frame, inner } = await blankDesign(page)
  const lottie = {
    name: 'fade.json',
    type: 'application/json',
    bytes: Buffer.from(JSON.stringify(LOTTIE)),
  }
  await dropOnCanvas(inner, [lottie])
  await expect(pictures(frame)).toHaveCount(1)
  // no other tab: the .json did not go on to the window as a text file
  await expect(page.locator('.tab')).toHaveCount(1)
  const src = (await pictures(frame).first().locator('img').first().getAttribute('src'))!
  const markup = svgOf(src)
  // an animated SVG editor file (svgArtworkOf: animated and sampled)
  expect(markup).toMatch(/@keyframes|<animate/)
  expect(markup).toContain('https://gladoffice.com/ns/svg/1')
  expect(Math.abs((await shownAspect(frame, 0)) - 2)).toBeLessThan(0.03)

  // pasted, the same
  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)
  expect(await pasteOnCanvas(inner, [lottie])).toBe(true)
  await expect(pictures(frame)).toHaveCount(2)
  expect(
    svgOf((await pictures(frame).nth(1).locator('img').first().getAttribute('src'))!),
  ).toContain('https://gladoffice.com/ns/svg/1')
})

test('an svg file dropped or pasted on the canvas becomes a picture with its own bytes and aspect', async ({
  page,
}) => {
  await page.goto('/')
  const { frame, inner } = await blankDesign(page)
  const svg = {
    name: 'wide.svg',
    type: 'image/svg+xml',
    bytes: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><!-- kept -->' +
        '<rect width="300" height="100" fill="#10b040"/></svg>',
    ),
  }
  await dropOnCanvas(inner, [svg])
  await expect(pictures(frame)).toHaveCount(1)
  await expect(pictures(frame).first().locator('img').first()).toHaveAttribute(
    'src',
    svgDataUrl(svg.bytes),
  )
  expect(Math.abs((await shownAspect(frame, 0)) - 3)).toBeLessThan(0.03)

  const view = (await frame.locator('.artboard-viewport').boundingBox())!
  await page.mouse.click(view.x + 20, view.y + 20)
  expect(await pasteOnCanvas(inner, [svg])).toBe(true)
  await expect(pictures(frame)).toHaveCount(2)
  await expect(pictures(frame).nth(1).locator('img').first()).toHaveAttribute(
    'src',
    svgDataUrl(svg.bytes),
  )

  // a file that cannot be read: the could-not-import toast, and no picture
  const broken = { name: 'broken.svg', type: 'image/svg+xml', bytes: Buffer.from('<svg><g></svg>') }
  await dropOnCanvas(inner, [broken])
  await expect(frame.locator('.app-toast')).toContainText('Could not import broken.svg')
  await expect(pictures(frame)).toHaveCount(2)
})

/** a design's first page exported to PNG at 1x: the file's bytes */
async function exportPng(page: Page, frame: FrameLocator, testInfo: TestInfo, name: string) {
  await frame.locator('.gladoffice-file-menu-trigger').click()
  await frame.getByRole('menuitem', { name: /^Export design/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Export' })
  await dialog.getByTitle('Export as PNG').click()
  await dialog.getByRole('button', { name: '1x', exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 120_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(`${name}-${download.suggestedFilename()}`)
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  return readFileSync(path)
}

test('a pattern in a placed SVG stays sharp when the canvas zooms in', async ({ page }) => {
  await page.goto('/')
  const drawing = (body: string) =>
    svgDataUrl(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><rect width="60" height="60" fill="${WHITE}"/>${body}</svg>`,
      ),
    )
  const cross = '<path d="M0 0L10 10M10 0L0 10" stroke="#000" stroke-width="1"/>'
  const crosses = Array.from(
    { length: 36 },
    (_, i) => `<g transform="translate(${(i % 6) * 10} ${Math.floor(i / 6) * 10})">${cross}</g>`,
  )
  // the same crosses twice, side by side in the page's middle: as a pattern, and drawn out
  const doc = createDocument({ name: 'Pattern', width: 1600, height: 1600 })
  const at = { naturalAspect: 1, y: 750, width: 100, height: 100 }
  doc.pages[0]!.elements = [
    createImage({
      ...at,
      id: 'pattern',
      x: 700,
      src: drawing(
        `<defs><pattern id="p" width="10" height="10" patternUnits="userSpaceOnUse">${cross}</pattern></defs><rect width="60" height="60" fill="url(#p)"/>`,
      ),
    }),
    createImage({ ...at, id: 'drawn', x: 800, src: drawing(crosses.join('')) }),
  ]
  const { frame } = await openDesign(page, doc, 'pattern')
  const picture = (id: string) => frame.locator(`.artboard-page-shell [data-el-id="${id}"] img`)
  await expect(picture('pattern')).toBeVisible()
  const width = async () => (await picture('pattern').boundingBox())!.width
  const zoomIn = frame.locator('[data-command="zoom.in"]')
  while ((await width()) < 350) {
    const before = await width()
    await zoomIn.click()
    await expect.poll(width).toBeGreaterThan(before)
  }
  /** the share of half-dark pixels, the edges, in 100 px of the picture beside the middle */
  const edges = async (id: string, side: -1 | 1) => {
    const box = (await picture(id).boundingBox())!
    const x = side < 0 ? box.x + box.width - 150 : box.x + 50
    const clip = { x, y: box.y + box.height / 2 - 50, width: 100, height: 100 }
    const png = (await page.screenshot({ clip })).toString('base64')
    return page.evaluate(async (b64) => {
      const image = new Image()
      image.src = `data:image/png;base64,${b64}`
      await image.decode()
      const canvas = new OffscreenCanvas(image.width, image.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const { data } = ctx.getImageData(0, 0, image.width, image.height)
      return data.filter((v, i) => i % 4 === 0 && v > 25 && v < 230).length / (data.length / 4)
    }, png)
  }
  const drawn = await edges('drawn', 1)
  expect(drawn).toBeGreaterThan(0)
  await expect.poll(() => edges('pattern', -1)).toBeLessThan(drawn * 2)
})

test('a text artwork placed in a design exports to PNG in its own font', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  // the same word in a GladOffice font and in a family no machine has: without the font
  // in the picture's markup both draw in the image's fallback font, alike
  const artwork = (family: string) =>
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100">' +
        `<rect width="400" height="100" fill="${WHITE}"/>` +
        `<text x="10" y="80" font-family="${family}" font-size="72" fill="#000000">Glad Type</text></svg>`,
    )
  const pngs: Buffer[] = []
  for (const family of ['Anton', 'No Such Face']) {
    const doc = createDocument({ name: family, width: 800, height: 200 })
    doc.pages[0]!.elements = [
      createImage({
        id: 'artwork',
        src: svgDataUrl(artwork(family)),
        naturalAspect: 4,
        x: 0,
        y: 0,
        width: 800,
        height: 200,
      }),
    ]
    const design = await openDesign(page, doc, family.replaceAll(' ', '-'))
    pngs.push(await exportPng(page, design.frame, testInfo, family.replaceAll(' ', '-')))
  }
  // the share of pixels whose darkness differs clearly between the two exports
  const differing = await page.evaluate(
    async (files) => {
      const darkness = async (b64: string) => {
        const bin = atob(b64)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(bitmap, 0, 0)
        const d = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
        const out = new Uint8Array(d.length / 4)
        for (let i = 0; i < out.length; i++) out[i] = 255 - d[i * 4]!
        return out
      }
      const [a, b] = await Promise.all(files.map(darkness))
      if (a!.length !== b!.length) return 1
      let n = 0
      for (let i = 0; i < a!.length; i++) if (Math.abs(a![i]! - b![i]!) > 96) n++
      return n / a!.length
    },
    pngs.map((p) => p.toString('base64')),
  )
  // Anton is a condensed display face: its words cover other pixels than the fallback's
  expect(differing).toBeGreaterThan(0.02)
})

test('Edit in the SVG Vector editor saves the artwork back into the design and undo restores it', async ({
  page,
}) => {
  await page.goto('/')
  const src = svgDataUrl(metadataOnly)
  const doc = createDocument({ name: 'Artwork', width: 1920, height: 1080 })
  doc.pages[0]!.elements = [
    createImage({
      id: 'artwork',
      name: 'Mover',
      src,
      naturalAspect: 160 / 90,
      x: 100,
      y: 100,
      width: 800,
      height: 450,
    }),
  ]
  const { frame } = await openDesign(page, doc, 'Artwork')
  const element = frame.locator('.artboard-page-shell [data-el-id="artwork"]')
  await expect(element).toBeVisible()
  const shown = () => element.locator('img').first().getAttribute('src')
  expect(await shown()).toBe(src)
  await element.click()
  await element.click({ button: 'right' })
  await frame.getByRole('menuitem', { name: 'Edit in the SVG Vector editor' }).click()

  // an SVG editor tab on the picture's own file, linked to the design
  const svg = await editor(page, 'svg')
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('Mover.svg')
  await expect(page.locator('.editor-panel:not([hidden]) [data-linked-chip]')).toHaveText(
    'Linked to Artwork.glad',
  )
  await expect(svg.getByRole('img', { name: /artboard/ })).toBeVisible()

  // a change, a layer rename, then Save: the design's picture is the editor's file
  await svg.getByRole('tab', { name: 'Layers' }).click()
  await svg.locator('.layer-row', { hasText: 'box' }).dblclick()
  const name = svg.getByRole('textbox', { name: 'Layer name' })
  await name.fill('moving box')
  await name.press('Enter')
  await expect(svg.locator('.layer-row', { hasText: 'moving box' })).toBeVisible()
  await page.keyboard.press('Control+s')
  await expect(page.locator('#notices')).toContainText('Image updated from its editing tab')
  await expect(page.locator('.tab[aria-selected="true"]')).not.toHaveAttribute('title', /Unsaved/)
  await expect.poll(shown).not.toBe(src)
  const edited = svgOf((await shown())!)
  // still SVG editor artwork: its animation and its project, with the change
  expect(edited).toContain('@keyframes')
  expect(edited).toMatch(/<metadata>\s*<gladoffice:svg [^>]+>\s*\{\s*"format": "glad-svg"/)
  expect(edited).toContain('moving box')

  // back in the design, Undo restores the picture
  await page.locator('.editor-panel:not([hidden]) [data-linked-chip]').click()
  await expect(page.locator('.tab[aria-selected="true"]')).not.toContainText('Mover')
  await frame.locator('.artboard-page-shell').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Control+z')
  await expect.poll(shown).toBe(src)
})
