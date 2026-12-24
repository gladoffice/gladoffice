// SPDX-License-Identifier: Apache-2.0
// The SVG editor's exports (docs/spec/svg-editor.md, Export; docs/spec/svg-bones.md, Save
// and export): a small animated drawing on two bones opens in the SVG editor through Open
// with, exports to video, GIF and a frame sequence with the planned frame count, and its
// animated SVG plays the parts where the sampler puts them.
import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { partMatrices } from '../../apps/svg/src/bones/pose'
import {
  applyMatrix,
  matrixForTransform,
  multiplyMatrices,
} from '../../apps/svg/src/model/geometry'
import type { Project, SceneNode } from '../../apps/svg/src/model/types'
import { planFrames } from '../../apps/svg/src/io/video-export'
import { dropFile, editor, fallbackFileApis, featureSvg, featureSvgOff } from './helpers'

test.skip(!featureSvg, featureSvgOff)

test.setTimeout(240_000)

const TRANSFORM = { rotation: 0, scaleX: 1, scaleY: 1 }

function part(id: string, x: number, y: number, size: number, color: string, boneId: string) {
  return {
    id,
    name: id,
    visible: true,
    locked: false,
    opacity: 1,
    transform: { x, y, ...TRANSFORM, anchorX: size / 2, anchorY: size / 2 },
    fill: { kind: 'solid', color },
    stroke: null,
    type: 'rect',
    width: size,
    height: size,
    rx: 0,
    boneId,
  } satisfies SceneNode
}

/** An arm on a hip: the hip turns linearly, the arm with easing; one part on each. */
const project: Project = {
  schema: 1,
  id: 'svg-export-fixture',
  name: 'rig',
  width: 120,
  height: 80,
  background: '#ffffff',
  fps: 10,
  duration: 1000,
  nodes: {
    body: part('body', 30, 30, 20, '#3276cd', 'hip'),
    hand: part('hand', 65, 35, 10, '#e01010', 'arm'),
  },
  rootIds: ['body', 'hand'],
  tracks: [
    {
      id: 'hip-rotation',
      nodeId: '',
      boneId: 'hip',
      property: 'rotation',
      keyframes: [
        { id: 'h0', time: 0, value: 0, easing: { kind: 'linear' } },
        { id: 'h1', time: 1000, value: 90, easing: { kind: 'linear' } },
      ],
    },
    {
      id: 'arm-rotation',
      nodeId: '',
      boneId: 'arm',
      property: 'rotation',
      keyframes: [
        { id: 'a0', time: 0, value: 0, easing: { kind: 'preset', name: 'easeInOutQuad' } },
        { id: 'a1', time: 1000, value: -60, easing: { kind: 'linear' } },
      ],
    },
  ],
  bones: {
    hip: { id: 'hip', name: 'hip', parentId: null, x: 40, y: 40, rotation: 0, length: 30 },
    arm: { id: 'arm', name: 'arm', parentId: 'hip', x: 30, y: 0, rotation: 0, length: 20 },
  },
  boneOrder: ['hip', 'arm'],
  ik: [],
}

/**
 * The fixture as the editor's file: its model in the GladOffice metadata. Without the
 * artwork hash the metadata is trusted (docs/spec/svg-editor.md, File format).
 */
const fixture = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">' +
    '<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">' +
    JSON.stringify({ format: 'glad-svg', ...project }) +
    '</gladoffice:svg></metadata>' +
    '<rect x="30" y="30" width="20" height="20" fill="#3276cd"/>' +
    '<rect x="65" y="35" width="10" height="10" fill="#e01010"/></svg>',
)

test.beforeEach(async ({ page }) => {
  await fallbackFileApis(page)
})

/** drops the fixture, which opens in the SVG editor (the default); returns the Export dialog */
async function openExport(page: Page) {
  await page.goto('/')
  await dropFile(page, 'rig.svg', fixture, 'image/svg+xml')
  const svg = await editor(page, 'svg')
  await svg.getByRole('button', { name: 'Export…', exact: true }).first().click()
  return svg.getByRole('dialog', { name: 'Export' })
}

type Dialog = Awaited<ReturnType<typeof openExport>>

/** exports the chosen tab and returns the downloaded file */
async function exportAs(page: Page, dialog: Dialog, tab: string, testInfo: TestInfo) {
  await dialog.getByRole('tab', { name: tab, exact: true }).click()
  const next = page.waitForEvent('download', { timeout: 200_000 })
  await dialog.getByRole('button', { name: 'Download', exact: true }).click()
  const download = await next
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  expect(await download.failure()).toBeNull()
  await expect(dialog.getByRole('button', { name: 'Download', exact: true })).toBeEnabled()
  return { name: download.suggestedFilename(), bytes: await readFile(path) }
}

const isMp4 = (bytes: Buffer) => bytes.subarray(4, 8).toString('latin1') === 'ftyp'
const isWebm = (bytes: Buffer) => bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))

/** The image frames of a GIF, read block by block. */
function gifFrameCount(bytes: Buffer): number {
  expect(bytes.subarray(0, 6).toString('latin1')).toMatch(/^GIF8[79]a$/)
  const skipSubBlocks = (at: number) => {
    while (bytes[at]! !== 0) at += bytes[at]! + 1
    return at + 1
  }
  const flags = bytes[10]!
  let at = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)
  let frames = 0
  while (at < bytes.length && bytes[at] !== 0x3b) {
    if (bytes[at] === 0x21) {
      at = skipSubBlocks(at + 2)
    } else if (bytes[at] === 0x2c) {
      frames += 1
      const local = bytes[at + 9]!
      at += 10 + (local & 0x80 ? 3 * 2 ** ((local & 7) + 1) : 0)
      at = skipSubBlocks(at + 1)
    } else {
      throw new Error(`unexpected GIF block ${bytes[at]} at ${at}`)
    }
  }
  return frames
}

/** The entries of a ZIP, from its end-of-central-directory record. */
function zipEntryCount(bytes: Buffer): number {
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  expect(end).toBeGreaterThan(0)
  return bytes.readUInt16LE(end + 10)
}

test('an animation exports to MP4, WebM, GIF and a frame sequence with the planned frame count', async ({
  page,
  browserName,
}, testInfo) => {
  const planned = planFrames(project, { scale: 1, fps: project.fps }).count
  expect(planned).toBe(10)
  const dialog = await openExport(page)

  const gif = await exportAs(page, dialog, 'Animated GIF', testInfo)
  expect(gif.name).toBe('rig.gif')
  expect(gifFrameCount(gif.bytes)).toBe(planned)

  const frames = await exportAs(page, dialog, 'Frame sequence (ZIP)', testInfo)
  expect(frames.name).toBe('rig.zip')
  // the frames, and the same frames as one sprite sheet with its atlas JSON
  expect(zipEntryCount(frames.bytes)).toBe(planned + 2)
  const zipped = unzipSync(new Uint8Array(frames.bytes))
  expect(Object.keys(zipped).filter((name) => name.startsWith('frame-'))).toHaveLength(planned)
  expect(zipped[`frame-${String(planned).padStart(4, '0')}.png`]).toBeDefined()
  // 10 frames of 120 x 80: 4 columns, 3 rows, 2 px apart
  const sheet = Buffer.from(zipped['rig.png']!)
  expect([sheet.readUInt32BE(16), sheet.readUInt32BE(20)]).toEqual([486, 244])
  const atlas = JSON.parse(strFromU8(zipped['rig.json']!)) as {
    frames: Record<string, { frame: { x: number; y: number; w: number; h: number } }>
    animations: Record<string, string[]>
    meta: Record<string, unknown>
  }
  expect(Object.keys(atlas.frames)).toHaveLength(planned)
  expect(atlas.frames['rig-0006']!.frame).toEqual({ x: 122, y: 82, w: 120, h: 80 })
  expect(atlas.animations.rig).toHaveLength(planned)
  expect(atlas.meta).toMatchObject({ image: 'rig.png', size: { w: 486, h: 244 }, fps: 10 })
  // the sheet's cell is the frame's picture (canvas round trips may move a channel by one)
  const differing = await page.evaluate(
    async ({ sheetBase64, frameBase64, x, y }) => {
      const pixels = async (base64: string, sx: number, sy: number) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const context = canvas.getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        return context.getImageData(sx, sy, 120, 80).data
      }
      const cell = await pixels(sheetBase64, x, y)
      const frame = await pixels(frameBase64, 0, 0)
      let count = 0
      let opaque = 0
      for (let i = 0; i < frame.length; i++) {
        if (Math.abs(cell[i]! - frame[i]!) > 2) count += 1
        if (i % 4 === 3 && frame[i]! > 0) opaque += 1
      }
      return { count, opaque }
    },
    {
      sheetBase64: sheet.toString('base64'),
      frameBase64: Buffer.from(zipped['frame-0006.png']!).toString('base64'),
      x: 122,
      y: 82,
    },
  )
  expect(differing.opaque).toBeGreaterThan(100)
  expect(differing.count).toBe(0)

  // Playwright's WebKit has no video encoder; the dialog says so (docs/spec/svg-editor.md)
  if (browserName === 'webkit') return
  // a browser without H.264 writes WebM instead, and the other way round, with a notice
  for (const tab of ['Video (MP4)', 'Video (WebM)']) {
    const video = await exportAs(page, dialog, tab, testInfo)
    expect(video.name).toMatch(/^rig\.(mp4|webm)$/)
    expect(video.name.endsWith('.mp4') ? isMp4(video.bytes) : isWebm(video.bytes)).toBe(true)
  }
})

/** A PNG's or RIFF's chunks: their type and data offset (docs/spec/svg-editor.md, APNG and animated WebP). */
function chunks(bytes: Buffer, riff: boolean): { type: string; at: number }[] {
  const found: { type: string; at: number }[] = []
  let at = riff ? 12 : 8
  while (at + 8 <= bytes.length) {
    const size = riff ? bytes.readUInt32LE(at + 4) : bytes.readUInt32BE(at)
    const type = bytes.subarray(riff ? at : at + 4, riff ? at + 4 : at + 8).toString('latin1')
    found.push({ type, at: at + 8 })
    at += 8 + size + (riff ? size & 1 : 4)
  }
  return found
}

/** the first frame's top-left pixel's alpha, decoded by the browser */
function cornerAlpha(page: Page, bytes: Buffer, mimeType: string): Promise<number> {
  return page.evaluate(
    async ({ base64, type }) => {
      const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([data], { type }))
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      return context.getImageData(0, 0, 1, 1).data[3]!
    },
    { base64: bytes.toString('base64'), type: mimeType },
  )
}

test('the APNG and WebP tabs download animated pictures that keep transparency', async ({
  page,
}, testInfo) => {
  const planned = planFrames(project, { scale: 1, fps: project.fps }).count
  const dialog = await openExport(page)
  await dialog.getByRole('tab', { name: 'Animated PNG (APNG)', exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Background' }).click()
  await page.getByRole('option', { name: 'Transparent', exact: true }).click()

  const apng = await exportAs(page, dialog, 'Animated PNG (APNG)', testInfo)
  // named apart from the still PNG
  expect(apng.name).toBe('rig-animated.png')
  const png = chunks(apng.bytes, false)
  const ihdr = png.find((chunk) => chunk.type === 'IHDR')!.at
  expect([apng.bytes.readUInt32BE(ihdr), apng.bytes.readUInt32BE(ihdr + 4)]).toEqual([120, 80])
  // colour type 6: RGBA
  expect(apng.bytes[ihdr + 9]).toBe(6)
  const actl = png.find((chunk) => chunk.type === 'acTL')!.at
  // every frame differs here; the drawing loops, so it plays forever (0)
  expect([apng.bytes.readUInt32BE(actl), apng.bytes.readUInt32BE(actl + 4)]).toEqual([planned, 0])
  expect(png.filter((chunk) => chunk.type === 'fcTL')).toHaveLength(planned)
  expect(await cornerAlpha(page, apng.bytes, 'image/apng')).toBe(0)

  // Safari's canvas writes no WebP: the tab is not offered (the artboard's canEncodeWebpFrames)
  const webpTab = dialog.getByRole('tab', { name: 'Animated WebP', exact: true })
  const canWebp = await page.evaluate(() =>
    document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp'),
  )
  if (!canWebp) {
    await expect(webpTab).toHaveCount(0)
    return
  }
  const webp = await exportAs(page, dialog, 'Animated WebP', testInfo)
  expect(webp.name).toBe('rig.webp')
  expect(webp.bytes.subarray(8, 12).toString('latin1')).toBe('WEBP')
  const riff = chunks(webp.bytes, true)
  expect(riff[0]!.type).toBe('VP8X')
  const flags = webp.bytes[riff[0]!.at]!
  // alpha (0x10) and animation (0x02)
  expect(flags & 0x12).toBe(0x12)
  expect([
    webp.bytes.readUIntLE(riff[0]!.at + 4, 3) + 1,
    webp.bytes.readUIntLE(riff[0]!.at + 7, 3) + 1,
  ]).toEqual([120, 80])
  const anim = riff.find((chunk) => chunk.type === 'ANIM')!.at
  expect(webp.bytes.readUInt16LE(anim + 4)).toBe(0)
  expect(riff.filter((chunk) => chunk.type === 'ANMF')).toHaveLength(planned)
  expect(await cornerAlpha(page, webp.bytes, 'image/webp')).toBe(0)
})

test('an SVG exports to dotLottie with its manifest', async ({ page }, testInfo) => {
  const dialog = await openExport(page)
  const exported = await exportAs(page, dialog, 'dotLottie', testInfo)
  expect(exported.name).toBe('rig.lottie')
  const files = unzipSync(new Uint8Array(exported.bytes))
  expect(JSON.parse(strFromU8(files['manifest.json']!))).toMatchObject({
    version: '1',
    animations: [{ id: 'rig' }],
  })
  const lottie = JSON.parse(strFromU8(files['animations/rig.json']!)) as Record<string, unknown>
  expect(lottie).toMatchObject({ fr: project.fps, w: project.width, h: project.height })
})

test('the Optimized SVG keeps the bone animation playing and drops the editor model', async ({
  page,
}, testInfo) => {
  const dialog = await openExport(page)
  const exported = await exportAs(page, dialog, 'Optimized SVG', testInfo)
  expect(exported.name).toBe('rig-optimized.svg')
  const markup = exported.bytes.toString('utf8')
  expect(markup).toContain('@keyframes')
  expect(markup).not.toMatch(/<metadata|gladoffice|data-name/)
  // the options panel came with the tab; Advanced is collapsed until opened
  await expect(dialog.getByText('Precision', { exact: true })).toBeVisible()
  await expect(dialog.locator('[data-plugin="collapseGroups"] input')).toBeHidden()

  // the same moments look the same as the Animated SVG's
  const animated = (await exportAs(page, dialog, 'Animated SVG', testInfo)).bytes.toString('utf8')
  const viewer = await page.context().newPage()
  const shot = async (svg: string, ms: number) => {
    await viewer.setContent(`<!doctype html><html><body style="margin:0">${svg}</body></html>`)
    await viewer.evaluate((t) => {
      for (const a of document.getAnimations()) {
        a.pause()
        a.currentTime = t
      }
    }, ms)
    return viewer.locator('svg').first().screenshot()
  }
  /** the share of pixels that differ clearly between two screenshots */
  const differing = (a: Buffer, b: Buffer) =>
    viewer.evaluate(
      async ([one, two]) => {
        const pixels = async (base64: string) => {
          const bitmap = await createImageBitmap(
            await (await fetch(`data:image/png;base64,${base64}`)).blob(),
          )
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')!
          context.drawImage(bitmap, 0, 0)
          return context.getImageData(0, 0, bitmap.width, bitmap.height).data
        }
        const [x, y] = [await pixels(one!), await pixels(two!)]
        if (x.length !== y.length) return 1
        let off = 0
        for (let i = 0; i < x.length; i += 4)
          if (Math.max(...[0, 1, 2, 3].map((k) => Math.abs(x[i + k]! - y[i + k]!))) > 40) off += 1
        return off / (x.length / 4)
      },
      [a.toString('base64'), b.toString('base64')],
    )
  for (const ms of [250, 750]) {
    const [a, b] = [await shot(animated, ms), await shot(markup, ms)]
    expect(await differing(a, b), `${ms} ms`).toBeLessThan(0.005)
  }
  await viewer.close()
})

test("the exported animated SVG's computed part matrices match the sampler at several times", async ({
  page,
}, testInfo) => {
  const dialog = await openExport(page)
  const exported = await exportAs(page, dialog, 'Animated SVG', testInfo)
  expect(exported.name).toBe('rig-animated.svg')
  const markup = exported.bytes.toString('utf8')
  expect(markup).toContain('data-gladoffice-bone')
  expect(markup).not.toContain('<metadata>')

  const viewer = await page.context().newPage()
  await viewer.setContent(`<!doctype html><html><body style="margin:0">${markup}</body></html>`)
  for (const time of [0, 250, 400, 730, 990]) {
    const measured = await viewer.evaluate((at) => {
      for (const animation of document.getAnimations()) {
        animation.pause()
        animation.currentTime = at
      }
      const result: Record<string, { matrix: number[]; x: number; y: number }> = {}
      for (const element of document.querySelectorAll<SVGRectElement>('rect[data-name]')) {
        const m = element.getCTM()!
        result[element.getAttribute('data-name')!] = {
          matrix: [m.a, m.b, m.c, m.d, m.e, m.f],
          x: Number(element.getAttribute('x') ?? 0),
          y: Number(element.getAttribute('y') ?? 0),
        }
      }
      return result
    }, time)
    const bones = partMatrices(project, time)
    for (const id of ['body', 'hand']) {
      const node = project.nodes[id]!
      const own = matrixForTransform(node.transform)
      const expected = multiplyMatrices(
        bones.get(id) ?? { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
        own,
      )
      const [a, b, c, d, e, f] = measured[id]!.matrix
      const size = node.type === 'rect' ? node.width : 0
      for (const point of [
        { x: 0, y: 0 },
        { x: size, y: size },
      ]) {
        // a pure move of the node is written as the element's own x and y
        const actual = applyMatrix(
          { a: a!, b: b!, c: c!, d: d!, e: e!, f: f! },
          { x: point.x + measured[id]!.x, y: point.y + measured[id]!.y },
        )
        const wanted = applyMatrix(expected, point)
        expect(Math.abs(actual.x - wanted.x), `${id} at ${time} ms`).toBeLessThan(1e-2)
        expect(Math.abs(actual.y - wanted.y), `${id} at ${time} ms`).toBeLessThan(1e-2)
      }
    }
  }
  await viewer.close()
})

/** One text layer in a GladOffice font (docs/spec/svg-editor.md, Text in exported SVGs). */
const textFixture = (() => {
  const words: Project = {
    ...project,
    id: 'svg-text-fixture',
    name: 'words',
    nodes: {
      title: {
        id: 'title',
        name: 'title',
        visible: true,
        locked: false,
        opacity: 1,
        transform: { x: 10, y: 50, ...TRANSFORM, anchorX: 0, anchorY: 0 },
        fill: { kind: 'solid', color: '#172033' },
        stroke: null,
        type: 'text',
        text: 'Hello',
        fontFamily: 'Inter',
        fontSize: 32,
        fontWeight: 400,
        textAnchor: 'start',
      },
    },
    rootIds: ['title'],
    tracks: [],
    bones: {},
    boneOrder: [],
  }
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80">' +
      '<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">' +
      JSON.stringify({ format: 'glad-svg', ...words }) +
      '</gladoffice:svg></metadata>' +
      '<text x="10" y="50" font-family="Inter" font-size="32">Hello</text></svg>',
  )
})()

test('an SVG export embeds fonts, converts text to outlines or keeps font names', async ({
  page,
}, testInfo) => {
  await page.goto('/')
  await dropFile(page, 'words.svg', textFixture, 'image/svg+xml')
  const svg = await editor(page, 'svg')
  await svg.getByRole('button', { name: 'Export…', exact: true }).first().click()
  const dialog = svg.getByRole('dialog', { name: 'Export' })
  await dialog.getByRole('tab', { name: 'Static SVG', exact: true }).click()
  const choice = (name: string) => dialog.getByRole('radio', { name: new RegExp(`^${name}`) })
  // Embed fonts is the default
  await expect(choice('Embed fonts')).toBeChecked()

  const embedded = (await exportAs(page, dialog, 'Static SVG', testInfo)).bytes.toString('utf8')
  expect(embedded).toContain('@font-face{font-family:"Inter"')
  expect(embedded).toContain('data:font/woff2;base64,')
  expect(embedded).toContain('<text')

  await choice('Convert to outlines').check()
  const outlined = (await exportAs(page, dialog, 'Static SVG', testInfo)).bytes.toString('utf8')
  expect(outlined).not.toContain('<text')
  expect(outlined).not.toContain('@font-face')
  expect(outlined).toMatch(/<path[^>]* d="M/)

  await choice('Font names only').check()
  const named = (await exportAs(page, dialog, 'Static SVG', testInfo)).bytes.toString('utf8')
  expect(named).toContain('font-family="Inter"')
  expect(named).not.toContain('@font-face')
  expect(named).toContain('<text')
})

/** A Latin line in Outfit and a Chinese line in Noto Sans SC (font-embedding.md, 7). */
const scopeFixture = (() => {
  const layer = (id: string, y: number, text: string, fontFamily: string): SceneNode => ({
    id,
    name: id,
    visible: true,
    locked: false,
    opacity: 1,
    transform: { x: 10, y, ...TRANSFORM, anchorX: 0, anchorY: 0 },
    fill: { kind: 'solid', color: '#172033' },
    stroke: null,
    type: 'text',
    text,
    fontFamily,
    fontSize: 24,
    fontWeight: 400,
    textAnchor: 'start',
  })
  const words: Project = {
    ...project,
    id: 'svg-scope-fixture',
    name: 'scope',
    width: 320,
    nodes: {
      latin: layer('latin', 30, 'GladOffice', 'Outfit'),
      chinese: layer('chinese', 70, '你好，世界。文档字体嵌入', 'Noto Sans SC'),
    },
    rootIds: ['latin', 'chinese'],
    tracks: [],
    bones: {},
    boneOrder: [],
  }
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80" viewBox="0 0 320 80">' +
      '<metadata><gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1" version="1">' +
      JSON.stringify(words) +
      '</gladoffice:svg></metadata>' +
      '<text x="10" y="30" font-family="Outfit" font-size="24">GladOffice</text>' +
      '<text x="10" y="70" font-family="Noto Sans SC" font-size="24">你好，世界。文档字体嵌入</text></svg>',
  )
})()

test('an SVG exports its fonts with each scope', async ({ page }, testInfo) => {
  await page.goto('/')
  await dropFile(page, 'scope.svg', scopeFixture, 'image/svg+xml')
  const svg = await editor(page, 'svg')
  await svg.getByRole('button', { name: 'Export…', exact: true }).first().click()
  const dialog = svg.getByRole('dialog', { name: 'Export' })
  await dialog.getByRole('tab', { name: 'Static SVG', exact: true }).click()
  const scope = (name: string) =>
    dialog.getByRole('radiogroup', { name: 'How much of each font' }).getByRole('radio', { name })
  // Used slices is the SVG export's default
  await expect(scope('Used slices')).toBeChecked()
  const rules = (text: string) => text.match(/@font-face\{/g)?.length ?? 0
  const sizes: Record<string, number> = {}
  const files: Record<string, string> = {}
  for (const name of ['Used slices', 'Whole font', 'Used characters']) {
    await scope(name).check()
    files[name] = (await exportAs(page, dialog, 'Static SVG', testInfo)).bytes.toString('utf8')
    sizes[name] = files[name].length
    expect(files[name]).toContain('@font-face{font-family:"Outfit"')
    expect(files[name]).toContain('@font-face{font-family:"Noto Sans SC"')
    expect(files[name]).toContain('<text')
  }
  expect(files['Used slices']).toContain('data:font/woff2;base64,')
  expect(files['Used slices']).not.toContain('data:font/ttf;base64,')
  expect(files['Whole font']).not.toContain('data:font/ttf;base64,')
  expect(rules(files['Whole font']!)).toBeGreaterThan(rules(files['Used slices']!))
  expect(files['Used characters']).toContain('data:font/ttf;base64,')
  expect(files['Used characters']).not.toContain('data:font/woff2;base64,')
  expect(rules(files['Used characters']!)).toBe(rules(files['Used slices']!))
  expect(sizes['Whole font']).toBeGreaterThan(sizes['Used slices']!)
  expect(sizes['Used slices']).toBeGreaterThan(sizes['Used characters']!)
  testInfo.annotations.push({ type: 'sizes', description: JSON.stringify(sizes) })
  // the scope is remembered for the drawing while the session lasts
  await dialog.getByRole('button', { name: 'Close export dialog', exact: true }).click()
  await svg.getByRole('button', { name: 'Export…', exact: true }).first().click()
  await dialog.getByRole('tab', { name: 'Static SVG', exact: true }).click()
  await expect(scope('Used characters')).toBeChecked()
})

test('a picture from the web is requested by nothing drawn, and an exported SVG keeps its address', async ({
  page,
}, testInfo) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('x.example')) requests.push(request.url())
  })
  await page.goto('/')
  const address = 'href="https://x.example/a.png"'
  const drawing =
    '<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="40mm" viewBox="0 0 120 80">' +
    `<rect width="30" height="30" fill="#3276cd"/><image ${address} width="50" height="50"/></svg>`
  await dropFile(page, 'web.svg', Buffer.from(drawing), 'image/svg+xml')
  const svg = await editor(page, 'svg')
  await svg.getByRole('button', { name: 'Export…', exact: true }).first().click()
  const dialog = svg.getByRole('dialog', { name: 'Export' })
  for (const tab of ['Static SVG', 'Optimized SVG']) {
    await dialog.getByRole('tab', { name: tab, exact: true }).click()
    const preview = dialog.locator('iframe')
    // the drawing is in the preview, its picture's address under a name nothing loads
    await expect(preview).toHaveAttribute('srcdoc', /data-gladoffice-href="https:\/\/x\.example/)
    await expect(preview).not.toHaveAttribute('srcdoc', / href="https:/)
    const file = (await exportAs(page, dialog, tab, testInfo)).bytes.toString('utf8')
    expect(file).toContain(` ${address}`)
    expect(file).toContain('width="60mm"')
  }
  expect(requests).toEqual([])
})
