// SPDX-License-Identifier: Apache-2.0
// Video and animated GIF export (docs/spec/editors.md, Video and animated GIF export): a
// 3-slide animated deck and a mobile-video template export through the Export dialog;
// the files are read back (Mediabunny demuxes them, the browser's WebCodecs decodes them)
// and their length, frame count and sampled frames are checked against the sampler; a deck
// with sounds has a sound track of the planned length (docs/spec/video.md, 4).
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { unzipSync } from 'fflate'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import {
  samplePage,
  sampleTimeline,
  segmentTiming,
} from '../../packages/artboard/src/animation/sample'
import { easing } from '../../packages/artboard/src/animation/easing'
import { materialMask } from '../../packages/artboard/src/animation/material'
import { documentSeed } from '../../packages/artboard/src/animation/random'
import { transitionFrame } from '../../packages/artboard/src/animation/transition-frame'
import { frameCount, planVideo } from '../../packages/artboard/src/export/video/plan'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import {
  dropFile,
  editor,
  fallbackFileApis,
  featureVideo,
  featureVideoOff,
  repoRoot,
} from './helpers'
import { GLAD_MIME, gladBytes } from './glad-file'
import { withoutNativeAac } from './helpers/without-native-aac'

test.skip(!featureVideo, featureVideoOff)

/** Mediabunny's browser bundle, put into the test page to read the files back */
const MEDIABUNNY = readFileSync(
  join(repoRoot, 'node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'),
  'utf8',
)

// the test page reads the files back with Mediabunny's bundle, put in as an inline script
test.use({ bypassCSP: true })

// Playwright's Linux WebKit encodes video once its media stack has started (the export's probe
// starts it: docs/spec/editors/design-animation.md, Video and animated GIF export › Encoding), but the read-back here decodes
// with WebCodecs, which it cannot; only the GIF export and the plain video export run there.
test.beforeEach(({ browserName }) => {
  test.skip(
    browserName === 'webkit' && !/GIF|WebKit/.test(test.info().title),
    'WebKit in Playwright cannot decode the video back',
  )
})

/** a 4 × 4 PNG of one colour */
function solidPng([r, g, b]: [number, number, number]): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(4, 0)
  header.writeUInt32BE(4, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.from([0, ...Array.from({ length: 4 }, () => [r, g, b]).flat()])
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat([row, row, row, row]))),
    chunk('IEND', Buffer.alloc(0)),
  ])
  return `data:image/png;base64,${png.toString('base64')}`
}

const fx = (effect: ElementAnimation['effect'], extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 1000, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

type Rgb = [number, number, number]
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
const mix = (a: Rgb, b: Rgb, k: number): Rgb => a.map((v, i) => v + (b[i]! - v) * k) as Rgb

const WHITE = '#ffffff'
const RED = '#e01010'
const BLUE = '#1030e0'
const GREEN = '#10b040'
const YELLOW = '#f0d020'
const DARK = '#202020'

/** three slides: a fade and a click fly-in, a push with a zoom, a fade with a wipe and a count */
function animatedDeck(): ArtboardDocument {
  const doc = createDocument({ name: 'Video deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const one = createPage(WHITE)
  one.elements = [
    createShape({
      id: 'red',
      x: 160,
      y: 140,
      width: 600,
      height: 600,
      fill: RED,
      animation: fx('fade'),
    }),
    createShape({
      id: 'blue',
      x: 1100,
      y: 140,
      width: 600,
      height: 600,
      fill: BLUE,
      animation: fx('fly-left', { trigger: 'click', order: 1, duration: 800 }),
    }),
  ]
  const two = createPage(GREEN)
  two.transition = { effect: 'push', duration: 600 }
  two.advanceAfter = 2000
  two.elements = [
    createShape({
      id: 'yellow',
      x: 660,
      y: 240,
      width: 600,
      height: 600,
      fill: YELLOW,
      animation: fx('zoom', { duration: 800 }),
    }),
  ]
  const three = createPage(DARK)
  three.transition = { effect: 'fade', duration: 500 }
  three.elements = [
    createShape({
      id: 'white',
      x: 160,
      y: 140,
      width: 700,
      height: 500,
      fill: WHITE,
      animation: fx('wipe'),
    }),
    createText({
      id: 'count',
      text: '1,250',
      x: 1000,
      y: 300,
      width: 800,
      height: 300,
      fontSize: 200,
      color: '#ffffff',
      animation: fx('count-up', { duration: 1200 }),
    }),
  ]
  doc.pages = [one, two, three]
  return doc
}

/** open `doc` and its Export dialog */
async function openExport(page: Page, doc: ArtboardDocument) {
  await fallbackFileApis(page)
  await page.goto('/')
  await dropFile(page, 'Video.glad', gladBytes(doc), GLAD_MIME)
  const frame = await editor(page, doc.kind === 'deck' ? 'slides' : 'design')
  await frame.locator('.gladoffice-file-menu-trigger').click()
  // a video's File menu says Export video (video.md, Words)
  await frame
    .getByRole('menuitem', { name: doc.kind === 'video' ? /^Export video/ : /^Export design/ })
    .click()
  return frame.getByRole('dialog', { name: 'Export' })
}

type Dialog = Awaited<ReturnType<typeof openExport>>

/** pick the dialog's options by their labels */
async function choose(dialog: Dialog, labels: string[]) {
  for (const label of labels) await dialog.getByRole('button', { name: label, exact: true }).click()
}

/** export and save; the file's bytes */
async function exportFile(page: Page, dialog: Dialog, testInfo: TestInfo): Promise<Buffer> {
  const next = page.waitForEvent('download', { timeout: 170_000 })
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  const download = await next
  // the document's name and one extension; Firefox names our .png of type image/apng .apng
  const firefox = page.context().browser()?.browserType().name() === 'firefox'
  expect(download.suggestedFilename()).toMatch(
    firefox ? /^[^.]+\.(mp4|webm|gif|apng|webp|pptx)$/ : /^[^.]+\.(mp4|webm|gif|png|webp|pptx)$/,
  )
  const path = testInfo.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  return readFileSync(path)
}

interface ReadBack {
  duration: number
  frames: number
  width: number
  height: number
  codec: string | null
  mime: string
  /** RGB at each probe, per sampled time */
  pixels: Rgb[][]
  /** the mean luminance (0–255) of each area, per sampled time */
  areas: number[][]
}

/** the file read back in the browser: Mediabunny demuxes, WebCodecs decodes */
async function readBack(
  page: Page,
  bytes: Buffer,
  probes: { t: number; at: [number, number][]; areas?: [number, number, number, number][] }[],
): Promise<ReadBack> {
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
      const areas: number[][] = []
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
        areas.push(
          (probe.areas ?? []).map(([x, y, w, h]) => {
            const d = ctx.getImageData(
              Math.round(x),
              Math.round(y),
              Math.round(w),
              Math.round(h),
            ).data
            let sum = 0
            for (let i = 0; i < d.length; i += 4)
              sum += 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!
            return sum / (d.length / 4)
          }),
        )
      }
      return {
        duration: await input.computeDuration(),
        frames: stats.packetCount,
        width: track.displayWidth,
        height: track.displayHeight,
        codec: track.codec,
        mime: await input.getMimeType(),
        pixels,
        areas,
      }
    },
    { b64: bytes.toString('base64'), probes },
  )
}

const near = (got: number[], want: Rgb, tolerance = 28) =>
  expect(Math.max(...got.map((v, i) => Math.abs(v - want[i]!)))).toBeLessThan(tolerance)

for (const container of ['MP4', 'WebM'] as const) {
  test(`a 3-slide animated deck exports to ${container} with the planned duration, frame count and the sampler's frames`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000)
    const doc = animatedDeck()
    const dialog = await openExport(page, doc)
    await dialog.getByTitle('Export as Video').click()
    await choose(dialog, [container, '720p', '30 fps', '3 s', 'All (3)'])
    const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
    const frames = frameCount(plan, 30)
    await expect(dialog.locator('[data-video-summary]')).toContainText(`${frames} frames`)
    const bytes = await exportFile(page, dialog, testInfo)

    const s = 720 / 1080
    const size = { width: 1920, height: 1080, seed: documentSeed(doc) }
    const at = (x: number, y: number): [number, number] => [x * s, y * s]
    const [one, two, three] = doc.pages as [
      (typeof doc.pages)[0],
      (typeof doc.pages)[0],
      (typeof doc.pages)[0],
    ]
    const click = plan.pages[0]!.clicks[0]!
    const fly = samplePage(one, click + 300, { ...size, clicks: [click] }).get('blue')!
    const pushAt = plan.pages[1]!.start + 300
    const push = transitionFrame('push', 600, 300)
    const edge = 1920 * ((push.xp ?? 0) / 100)
    const fadeAt = plan.pages[2]!.start + 250
    const fade = transitionFrame('fade', 500, 250).opacity!
    const probes = [
      { t: 0, at: [at(460, 440)] },
      { t: 500, at: [at(460, 440)] },
      { t: 1500, at: [at(460, 440), at(1400, 440)] },
      // the click build flies in from the left at its planned time
      { t: click + 300, at: [at(1400 + (fly.x ?? 0), 440)] },
      // the push: the old slide on the left of the new one's edge, the new one on the right
      { t: pushAt, at: [at(edge - 80, 1000), at(edge + 80, 1000)] },
      { t: plan.pages[1]!.start + 1500, at: [at(960, 540)] },
      // the fade: the new slide's background over the old one's
      { t: fadeAt, at: [at(960, 1000)] },
    ]
    const got = await readBack(page, bytes, probes)

    expect(got.mime).toContain(container === 'MP4' ? 'mp4' : 'webm')
    expect(got.codec).toBe(container === 'MP4' ? 'avc' : 'vp9')
    expect([got.width, got.height]).toEqual([1280, 720])
    expect(got.frames).toBe(frames)
    expect(Math.abs(got.duration - plan.duration / 1000)).toBeLessThan(1 / 30 + 1e-6)

    const red = (t: number) => samplePage(one, t, size).get('red')!.opacity ?? 1
    near(got.pixels[0]![0]!, hex(WHITE))
    near(got.pixels[1]![0]!, mix(hex(WHITE), hex(RED), red(500)))
    near(got.pixels[2]![0]!, hex(RED))
    near(got.pixels[2]![1]!, hex(WHITE))
    near(got.pixels[3]![0]!, mix(hex(WHITE), hex(BLUE), fly.opacity ?? 1))
    near(got.pixels[4]![0]!, hex(WHITE))
    near(got.pixels[4]![1]!, hex(GREEN))
    expect(samplePage(two, 1500, size).get('yellow')!.scale ?? 1).toBe(1)
    near(got.pixels[5]![0]!, hex(YELLOW))
    near(got.pixels[6]![0]!, mix(hex(GREEN), hex(DARK), fade))
    expect(three.elements).toHaveLength(2)
  })
}

test("a slide's pause point holds the picture in the MP4", async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Pause deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const box = { x: 160, y: 140, width: 600, height: 600 }
  doc.pages = [
    {
      ...createPage(WHITE),
      timeline: { length: 1500, segments: [{ start: 0 }, { start: 500 }] },
      elements: [
        createShape({ id: 'red', ...box, fill: RED }),
        createShape({
          id: 'blue',
          ...box,
          x: 1100,
          fill: BLUE,
          animation: fx('fade', { at: 500, duration: 200 }),
        }),
      ],
    },
  ]
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['MP4', '720p', '30 fps'])
  // its 1.5 s and a look at the red box, 1.5 s
  await expect(dialog.locator('[data-video-summary]')).toContainText('90 frames')
  const bytes = await exportFile(page, dialog, testInfo)
  const blue: [number, number] = [(1400 * 2) / 3, (440 * 2) / 3]
  const got = await readBack(
    page,
    bytes,
    [400, 1000, 1900, 2500].map((t) => ({ t, at: [blue] })),
  )
  expect(got.frames).toBe(90)
  for (const [k, colour] of [WHITE, WHITE, WHITE, BLUE].entries())
    near(got.pixels[k]![0]!, hex(colour))
})

test('a slide clicks cannot carry goes to PowerPoint as clips', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Clip deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const box = { x: 1100, y: 140, width: 600, height: 600 }
  doc.pages = [
    createPage(WHITE),
    {
      ...createPage(WHITE),
      // the fade runs over the pause point
      timeline: { length: 1500, segments: [{ start: 0 }, { start: 500 }] },
      elements: [
        createShape({
          id: 'blue',
          ...box,
          fill: BLUE,
          animation: fx('fade', { at: 300, duration: 400 }),
        }),
      ],
    },
  ]
  const dialog = await openExport(page, doc)
  await dialog.getByText('As video clips: Slide 2').click()
  await expect(dialog.getByTestId('export-slide-clips')).toBeChecked()
  const zip = unzipSync(new Uint8Array(await exportFile(page, dialog, testInfo)))
  const clips = Object.keys(zip)
    .filter((name) => name.endsWith('.mp4'))
    .sort()
  expect(clips).toHaveLength(2)
  const blue: [number, number] = [1400, 440]
  const [first, second] = [
    await readBack(page, Buffer.from(zip[clips[0]!]!), [
      { t: 0, at: [blue] },
      { t: 480, at: [blue] },
    ]),
    await readBack(page, Buffer.from(zip[clips[1]!]!), [
      { t: 0, at: [blue] },
      { t: 900, at: [blue] },
    ]),
  ]
  expect([first.frames, second.frames]).toEqual([15, 30])
  near(first.pixels[0]![0]!, hex(WHITE))
  near(second.pixels[1]![0]!, hex(BLUE))
  // the click goes on from the picture the first clip stopped on
  near(second.pixels[0]![0]!, first.pixels[1]![0]!)
  expect(first.pixels[1]![0]![0]).toBeLessThan(200)
})

test('an effect one picture cannot carry is captured as the player shows it', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Rich motion', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const one = createPage(WHITE)
  one.elements = [
    // text segments rising in their lines: cut from pictures of the text (glyphs.ts)
    createText({
      id: 'title',
      text: 'Segments rise',
      x: 100,
      y: 80,
      width: 1700,
      height: 220,
      fontSize: 160,
      color: '#101010',
      animation: fx('text-rise', { duration: 1200 }),
    }),
    // a material mask, a blur, squash and stretch, typing dots and plates: the compositor
    createShape({
      id: 'ink',
      x: 100,
      y: 400,
      width: 500,
      height: 500,
      fill: RED,
      animation: fx('ink-roll', { duration: 1200 }),
    }),
    createShape({
      id: 'focus',
      x: 700,
      y: 400,
      width: 300,
      height: 300,
      fill: BLUE,
      animation: fx('focus-in'),
    }),
    createShape({
      id: 'pop',
      x: 1100,
      y: 400,
      width: 300,
      height: 300,
      fill: GREEN,
      animation: fx('squash-pop'),
    }),
    createShape({
      id: 'chat',
      x: 1500,
      y: 400,
      width: 300,
      height: 200,
      fill: YELLOW,
      animation: fx('chat-pop'),
    }),
  ]
  const two = createPage(DARK)
  two.transition = { effect: 'cube', duration: 1000 }
  two.elements = [
    createShape({
      id: 'plates',
      x: 700,
      y: 300,
      width: 500,
      height: 500,
      fill: WHITE,
      animation: fx('plate-register'),
    }),
  ]
  doc.pages = [one, two]
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['WebM', '720p', '30 fps', '3 s', 'All (2)'])
  const bytes = await exportFile(page, dialog, testInfo)
  const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
  const s = 720 / 1080
  const area = (x: number, y: number, w: number, h: number): [number, number, number, number] => [
    x * s,
    y * s,
    w * s,
    h * s,
  ]
  const title = area(100, 80, 1700, 220)
  const ink = area(100, 400, 500, 500)
  const steps = plan.pages[0]!.timeline.auto
  const frame = (n: number) => (n * 1000) / 30
  // probe each frame in its middle: a decoded frame is the one whose time is at or before
  const mid = (n: number) => frame(n) + 500 / 30
  const frames = Array.from({ length: 40 }, (_, n) => n)
  // the title's one line rises over the whole effect, eased (pieces.ts plays the same)
  const rise = steps.find((x) => x.id === 'title')!.seg!
  const { d } = segmentTiming(rise, 1200, 1)
  const risen = (n: number) => easing(rise.e)(Math.min(1, frame(n) / d))
  const firstRisen = (k: number) => frames.find((n) => risen(n) >= k)!
  const rising = [firstRisen(0.25), firstRisen(0.5), firstRisen(0.8)]
  // the ink: the share of the square its material mask shows at a frame
  const roll = steps.find((x) => x.id === 'ink')!.mask!
  const map = materialMask(roll.p, roll.s, roll.w, roll.h, roll.q)
  const inked = (n: number) => {
    const mk = sampleTimeline(plan.pages[0]!.timeline, frame(n)).get('ink')!.mk ?? 1
    const p = roll.ps[Math.round(mk * (roll.n - 1))]! * 1.08
    let sum = 0
    for (const v of map) sum += Math.min(1, Math.max(0, (p - v) / 0.08))
    return sum / map.length
  }
  const inking = frames.reduce((a, b) =>
    Math.abs(inked(b) - 0.5) < Math.abs(inked(a) - 0.5) ? b : a,
  )
  const got = await readBack(page, bytes, [
    { t: 0, at: [], areas: [title, ink] },
    ...rising.map((n) => ({ t: mid(n), at: [], areas: [title] })),
    { t: mid(inking), at: [], areas: [ink] },
    {
      t: 2900,
      at: [
        [850 * s, 550 * s],
        [1250 * s, 550 * s],
      ],
      areas: [title, ink],
    },
    { t: plan.pages[1]!.start + 2000, at: [[950 * s, 550 * s]], areas: [] },
  ])
  expect(got.frames).toBe(frameCount(plan, 30))
  const [start, r1, r2, r3, rolled, end] = got.areas as number[][]
  /** how much of the element shows, from its area's luminance: 0 nothing, 1 all of it */
  const shown = (l: number, k: 0 | 1) => (start![k]! - l) / (start![k]! - end![k]!)
  // nothing before the title rises and the ink rolls, all of them at the end
  expect(start![0]!).toBeGreaterThan(250)
  expect(start![1]!).toBeGreaterThan(250)
  expect(start![0]! - end![0]!).toBeGreaterThan(10)
  // the title rises into its line frame by frame, as the player shows it: more of it at
  // each of the frames where the sampler has it a quarter, half and four fifths risen
  const [a, b, c] = [shown(r1![0]!, 0), shown(r2![0]!, 0), shown(r3![0]!, 0)]
  expect(b).toBeGreaterThan(a + 0.05)
  expect(c).toBeGreaterThan(b + 0.05)
  expect(b).toBeGreaterThan(0.1)
  expect(b).toBeLessThan(0.95)
  // the ink shows as much of the square as its mask frame does
  expect(Math.abs(shown(rolled![0]!, 1) - inked(inking))).toBeLessThan(0.15)
  near(got.pixels[5]![0]!, hex(BLUE))
  near(got.pixels[5]![1]!, hex(GREEN))
  near(got.pixels[6]![0]!, hex(WHITE))
})

test('an animated deck exports to a looping GIF of the planned length', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  const doc = animatedDeck()
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Animated GIF').click()
  await choose(dialog, ['360p', '10 fps', '3 s', 'All (3)'])
  const bytes = await exportFile(page, dialog, testInfo)
  expect(bytes.subarray(0, 6).toString('latin1')).toBe('GIF89a')
  expect([bytes.readUInt16LE(6), bytes.readUInt16LE(8)]).toEqual([640, 360])
  // the frames' delays add up to the video's length (cs)
  const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
  let total = 0
  for (let i = 0; i + 5 < bytes.length; i++)
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 4)
      total += bytes.readUInt16LE(i + 4)
  expect(total).toBe(Math.round(plan.duration / 10))
  expect(bytes.includes(Buffer.from('NETSCAPE2.0'))).toBe(true)
})

test('an animated deck exports to APNG and animated WebP of the planned length', async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000)
  const doc = animatedDeck()
  const plan = planVideo(doc, { pages: [0, 1, 2], perPage: 3000 })
  const frames = frameCount(plan, 10)
  /** the browser's own frame count of an animated image (ImageDecoder) */
  const decoded = (bytes: Buffer, type: string) =>
    page.evaluate(
      async ([b64, type]) => {
        const bin = atob(b64!)
        const data = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
        const decoder = new ImageDecoder({ data, type: type! })
        await decoder.tracks.ready
        return decoder.tracks.selectedTrack!.frameCount
      },
      [bytes.toString('base64'), type],
    )

  // APNG: a PNG with acTL, fcTL delays (frames over the rate) adding up to the length
  let dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Animated GIF').click()
  await choose(dialog, ['APNG', '360p', '10 fps', '3 s', 'All (3)'])
  const apng = await exportFile(page, dialog, testInfo)
  expect([...apng.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  expect([apng.readUInt32BE(16), apng.readUInt32BE(20)]).toEqual([640, 360])
  let written = 0
  let delays = 0
  for (let at = 8; at < apng.length;) {
    const n = apng.readUInt32BE(at)
    const type = apng.toString('latin1', at + 4, at + 8)
    if (type === 'acTL') {
      written = apng.readUInt32BE(at + 8)
      expect(apng.readUInt32BE(at + 12)).toBe(0)
    }
    if (type === 'fcTL') delays += apng.readUInt16BE(at + 28) / apng.readUInt16BE(at + 30)
    at += 12 + n
  }
  expect(written).toBeGreaterThan(1)
  expect(delays * 10).toBeCloseTo(frames, 6)
  expect(await decoded(apng, 'image/png')).toBe(written)

  // animated WebP: VP8X, ANIM looping forever, ANMF durations adding up to the length in ms
  await page.goto('about:blank')
  dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Animated GIF').click()
  await choose(dialog, ['WebP', '360p', '10 fps', '3 s', 'All (3)'])
  const webp = await exportFile(page, dialog, testInfo)
  expect(webp.toString('latin1', 0, 4)).toBe('RIFF')
  expect(webp.toString('latin1', 8, 16)).toBe('WEBPVP8X')
  expect([webp.readUIntLE(24, 3) + 1, webp.readUIntLE(27, 3) + 1]).toEqual([640, 360])
  let anmf = 0
  let ms = 0
  for (let at = 12; at < webp.length;) {
    const type = webp.toString('latin1', at, at + 4)
    const n = webp.readUInt32LE(at + 4)
    if (type === 'ANIM') expect(webp.readUInt16LE(at + 12)).toBe(0)
    if (type === 'ANMF') {
      anmf++
      ms += webp.readUIntLE(at + 20, 3)
    }
    at += 8 + n + (n % 2)
  }
  expect(anmf).toBeGreaterThan(1)
  expect(ms).toBe(frames * 100)
  expect(await decoded(webp, 'image/webp')).toBe(anmf)
})

// a 3 × 3 grid over the 720 × 1280 frame
const SPOTS: [number, number][] = [180, 360, 540].flatMap((x) =>
  [320, 640, 960].map((y): [number, number] => [x, y]),
)

test('a mobile-video template exports to video', async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const id = 'mobile-video-hollis-grill-route-g3351'
  const template = JSON.parse(
    readFileSync(join(repoRoot, 'packages/templates/templates', `${id}.json`), 'utf8'),
  )
  // the template's pictures as plain colour (the test has no picture site)
  const json = JSON.stringify(template).replace(
    /"asset:[^"]*"/g,
    JSON.stringify(solidPng([200, 40, 160])),
  )
  // the document's own fields only: the catalog's (created, tags, palette…) are no .glad fields
  const { name, width, height, pages, audio, motion, film } = JSON.parse(json)
  const doc: ArtboardDocument = {
    ...createDocument({ name, width, height }),
    ...{ pages, audio, motion, film },
    id: 'video-template-test',
  }
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['WebM', '720p', '30 fps'])
  const bytes = await exportFile(page, dialog, testInfo)
  const plan = planVideo(doc, { pages: [0], perPage: 5000 })
  const got = await readBack(page, bytes, [
    { t: 0, at: SPOTS },
    { t: plan.duration - 100, at: SPOTS },
  ])
  expect([got.width, got.height]).toEqual([720, 1280])
  expect(got.frames).toBe(frameCount(plan, 30))
  expect(Math.abs(got.duration - plan.duration / 1000)).toBeLessThan(1 / 30 + 1e-6)
  // it moved: the first frame is not the last at one of the spots (the centre alone can
  // stay still once an all-zero inset clips to its box, as the preview does)
  const moved = got.pixels[0]!.map((first, k) =>
    Math.max(...first.map((v, i) => Math.abs(v - got.pixels[1]![k]![i]!))),
  )
  expect(Math.max(...moved)).toBeGreaterThan(10)
})

test('a deck exports to video in Linux WebKit', async ({ page }, testInfo) => {
  // WebKitGTK and WPE answer no to every encoder until their media stack has started; the
  // export's probe starts it, so the dialog writes the video instead of refusing
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Video deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  const one = createPage(WHITE)
  one.elements = [
    createShape({
      id: 'red',
      x: 160,
      y: 140,
      width: 600,
      height: 600,
      fill: RED,
      animation: fx('fade'),
    }),
  ]
  doc.pages = [one]
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['MP4', '720p', '30 fps', '3 s'])
  const bytes = await exportFile(page, dialog, testInfo)
  await expect(dialog.getByText('This browser cannot export video')).toHaveCount(0)
  // an MP4 (ftyp box) or, where H.264 is missing, a WebM (EBML header)
  const mp4 = bytes.subarray(4, 8).toString('latin1') === 'ftyp'
  const webm = bytes.readUInt32BE(0) === 0x1a45dfa3
  expect(mp4 || webm).toBe(true)
  expect(bytes.length).toBeGreaterThan(1000)
})

test('texts in disjoint time windows export to MP4 one at a time', async ({ page }, testInfo) => {
  // docs/spec/editors/design-animation.md, Video and animated GIF export › Element times:
  // a counter's middle value shows for 70 ms; read from its file, it once showed all scene
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Times', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = createPage(WHITE)
  scene.advanceAfter = 2000
  const word = (id: string, x: number, time: { start?: number; end?: number }) =>
    createText({
      id,
      text: 'MM',
      x,
      y: 340,
      width: 500,
      height: 400,
      fontSize: 280,
      fontWeight: 900,
      color: DARK,
      time,
    })
  scene.elements = [
    word('a', 100, { end: 1000 }),
    word('b', 710, { start: 1000, end: 1070 }),
    word('c', 1320, { start: 1070 }),
  ]
  doc.pages = [scene]
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['MP4', '720p', '30 fps'])
  const bytes = await exportFile(page, dialog, testInfo)
  const s = 720 / 1080
  const area = (x: number): [number, number, number, number] => [x * s, 340 * s, 500 * s, 400 * s]
  const areas = [area(100), area(710), area(1320)]
  const got = await readBack(page, bytes, [
    { t: 500, at: [], areas },
    { t: 1500, at: [], areas },
  ])
  // dark where the text shows, white where it does not
  const shown = got.areas.map((frame) => frame.map((l) => l < 235))
  expect(shown).toEqual([
    [true, false, false],
    [false, false, true],
  ])
})

test('a film with bloom exports with its bright pixels spread and its gain keys followed', async ({
  page,
}, testInfo) => {
  // docs/spec/motion/film-post.md, 11.8: a white square on a dark ground glows past its edges
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Bloom', width: 1920, height: 1080 })
  doc.kind = 'video'
  const scene = createPage('#101010')
  scene.advanceAfter = 2000
  scene.elements = [
    createShape({ id: 'light', x: 810, y: 390, width: 300, height: 300, fill: WHITE }),
  ]
  doc.pages = [scene]
  // the gain held at 0.3 to 1 s, then raised to 0.9 (a flash)
  doc.film = {
    motionBlur: false,
    bloom: {
      threshold: 0.5,
      radius: 24,
      keys: [
        { at: 1000, value: 0.3 },
        { at: 1033, value: 0.9 },
      ],
    },
  }
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['MP4', '720p', '30 fps'])
  const bytes = await exportFile(page, dialog, testInfo)
  const s = 720 / 1080
  // a band 40 px wide just right of the square, one far off in a corner, the square itself
  const band: [number, number, number, number] = [1115 * s, 450 * s, 40 * s, 180 * s]
  const far: [number, number, number, number] = [40 * s, 40 * s, 200 * s, 200 * s]
  const inside: [number, number, number, number] = [900 * s, 480 * s, 120 * s, 120 * s]
  const got = await readBack(page, bytes, [
    { t: 500, at: [], areas: [band, far, inside] },
    { t: 1500, at: [], areas: [band, far, inside] },
  ])
  const [[glow, ground, white], [flash, groundLater]] = got.areas as [number[], number[]]
  // the dark ground is #101010 (16) where no light reaches; the square stays white
  expect(ground).toBeLessThan(22)
  expect(groundLater!).toBeLessThan(24)
  expect(white).toBeGreaterThan(245)
  // the light spreads past the square's edge, and three times the gain spreads more of it
  expect(glow).toBeGreaterThan(ground! + 10)
  expect(flash!).toBeGreaterThan(glow! + 15)
})

test('Cancel stops a video export and saves nothing', async ({ page }) => {
  test.setTimeout(120_000)
  const doc = animatedDeck()
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['1080p', '60 fps', '10 s', 'All (3)'])
  let downloads = 0
  page.on('download', () => downloads++)
  await dialog.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(dialog.locator('[data-video-progress]')).toContainText(/Frame \d+ of \d+/)
  // a native <progress> (docs/spec/quality.md, Web platform)
  await expect(dialog.locator('[data-video-progress] progress')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Export', exact: true })).toBeEnabled()
  await page.waitForTimeout(1500)
  expect(downloads).toBe(0)
})

/** the file's sound track as Mediabunny and WebCodecs read it back: null without one */
async function readAudio(page: Page, bytes: Buffer) {
  await page.addScriptTag({ content: MEDIABUNNY })
  return page.evaluate(async (b64) => {
    const mb = (window as unknown as { Mediabunny: typeof import('mediabunny') }).Mediabunny
    const bin = atob(b64)
    const data = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
    const input = new mb.Input({ source: new mb.BufferSource(data), formats: mb.ALL_FORMATS })
    const audio = await input.getPrimaryAudioTrack()
    if (!audio) return null
    // the loudest sample: the sounds are in it
    let peak = 0
    for await (const sample of new mb.AudioSampleSink(audio).samples()) {
      const n = sample.numberOfFrames
      const plane = new Float32Array(n)
      sample.copyTo(plane, { planeIndex: 0, format: 'f32-planar' })
      for (const v of plane) peak = Math.max(peak, Math.abs(v))
      sample.close()
    }
    return {
      codec: audio.codec,
      channels: audio.numberOfChannels,
      rate: audio.sampleRate,
      duration: await audio.computeDuration(),
      peak,
    }
  }, bytes.toString('base64'))
}

test.describe('without native AAC', () => {
  // the routes that refuse AAC in Workers see each Worker script (helpers/without-native-aac.ts)
  test.use({ serviceWorkers: 'block' })

  test('a deck with sound effects exports to MP4 with an audio track of the planned length', async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000)
    // neither the page's nor the export Worker's AAC encoder takes it, as in Firefox and
    // Chromium without proprietary codecs: the export still chooses AAC, which the bundled
    // encoder writes (docs/spec/video.md, 4)
    const aac = await withoutNativeAac(page)
    const doc = createDocument({ name: 'Sound deck', width: 1920, height: 1080 })
    doc.kind = 'deck'
    const one = createPage(WHITE)
    one.transitionSound = 'chime'
    one.elements = [
      createShape({
        id: 'red',
        x: 160,
        y: 140,
        width: 600,
        height: 600,
        fill: RED,
        animation: fx('fade', { sound: 'whoosh' }),
      }),
    ]
    const two = createPage(GREEN)
    two.transition = { effect: 'fade', duration: 500 }
    two.transitionSound = 'pop'
    two.advanceAfter = 2000
    doc.pages = [one, two]
    const dialog = await openExport(page, doc)
    await dialog.getByTitle('Export as Video').click()
    await choose(dialog, ['MP4', '720p', '30 fps', '3 s', 'All (2)'])
    // a document with sound exports it by default
    await expect(dialog.getByRole('checkbox', { name: 'Sound' })).toBeChecked()
    const plan = planVideo(doc, { pages: [0, 1], perPage: 3000 })
    const bytes = await exportFile(page, dialog, testInfo)

    const got = await readAudio(page, bytes)

    expect(got).not.toBeNull()
    // a browser that encodes no H.264 writes the deck as WebM with Opus (the export's fallback)
    const mp4 = Buffer.from(bytes).subarray(4, 8).toString('latin1') === 'ftyp'
    // MP4 sound is AAC: the browser's encoder, else the bundled one (docs/spec/video.md, 4)
    expect(got!.codec).toBe(mp4 ? 'aac' : 'opus')
    if (mp4) {
      // here the bundled one, not a browser encoder: the export Worker refused AAC itself
      // (the page's probe alone also fetches the encoder)
      expect(aac.bundledAacRan()).toBe(true)
      expect(aac.workerRefusedAac()).toBe(true)
    }
    expect(got!.channels).toBe(2)
    expect(got!.rate).toBe(48_000)
    // the planned length, give or take the codec's frame (AAC 1024, Opus 960 samples)
    expect(Math.abs(got!.duration - plan.duration / 1000)).toBeLessThan(0.1)
    expect(got!.peak).toBeGreaterThan(0.01)
    expect(got!.peak).toBeLessThan(1)
  })

  test('an encoding context that cannot load the bundled AAC encoder writes Opus, else no sound', async ({
    page,
  }, testInfo) => {
    test.setTimeout(240_000)
    // offline: no browser AAC encoder and the bundled one's .wasm does not load either
    await withoutNativeAac(page)
    await page.context().route(/\/fdk_aac[^/]*\.wasm(?:\?.*)?$/, (route) => route.abort())
    const doc = createDocument({ name: 'Offline sound', width: 1920, height: 1080 })
    doc.kind = 'deck'
    const one = createPage(WHITE)
    one.transitionSound = 'chime'
    one.advanceAfter = 2000
    doc.pages = [one]
    const dialog = await openExport(page, doc)
    await dialog.getByTitle('Export as Video').click()
    await choose(dialog, ['MP4', '720p', '30 fps'])
    const bytes = await exportFile(page, dialog, testInfo)
    // the notice first, in the editor: it shows for 8 s, less than reading the file back takes
    if (Buffer.from(bytes).subarray(4, 8).toString('latin1') === 'ftyp')
      await expect(
        (await editor(page, 'slides')).getByText(
          /The sound is Opus because this browser cannot encode AAC/,
        ),
      ).toBeVisible()
    // the encoder writes and muxes the Opus sound, and the file reopens with it
    const got = await readAudio(page, bytes)
    expect(got).not.toBeNull()
    expect(got!.codec).toBe('opus')
    expect(Math.abs(got!.duration - 2)).toBeLessThan(0.1)
    expect(got!.peak).toBeGreaterThan(0.01)
  })
})

test("a video document's music clip is in the exported WebM", async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  const doc = createDocument({ name: 'Music video', width: 1920, height: 1080 })
  doc.kind = 'video'
  const one = createPage(WHITE)
  one.advanceAfter = 1500
  const two = createPage(GREEN)
  two.advanceAfter = 1500
  doc.pages = [one, two]
  // its only sound: a looped built-in sound on the Music lane across both scenes
  doc.audio = [
    { id: 'm', track: 'music', src: 'chime', name: 'Chime', start: 0, duration: 3000, loop: true },
  ]
  const dialog = await openExport(page, doc)
  await dialog.getByTitle('Export as Video').click()
  await choose(dialog, ['WebM', '720p', '30 fps'])
  // a video is all of its scenes, and its sound is on by default
  await expect(dialog.getByRole('checkbox', { name: 'Sound' })).toBeChecked()
  const bytes = await exportFile(page, dialog, testInfo)
  const got = await readAudio(page, bytes)
  expect(got).not.toBeNull()
  expect(got!.codec).toBe('opus')
  expect(Math.abs(got!.duration - 3)).toBeLessThan(0.1)
  expect(got!.peak).toBeGreaterThan(0.01)
})
