// SPDX-License-Identifier: Apache-2.0
// Animation formats in and out (docs/spec/image-editor.md, Animation → Formats in and
// Formats out): GIF, APNG and animated WebP keep their frames' delays and the loop through
// open, save and open; our own APNG and WebP readers compose offsets, blend and dispose.
// Node has no canvas codec: still PNGs are real (node:zlib, unfiltered RGBA) and still WebPs
// are stand-ins (a VP8L chunk carrying the size and the raw pixels); the container logic is
// what is tested here, the real pixels in the browser (E2E).
import { inflateSync, deflateSync } from 'node:zlib'
import {
  pngChunk,
  riffChunk,
  riffWebp,
  writeAnimatedWebp,
  writeApng,
} from '@gladoffice/platform/animated-image'
import { GIFEncoder } from 'gifenc'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { framesGroup, framesOf, setLoop } from '../src/animation/frames'
import { decode, encodeLayers, type SaveType } from '../src/codec'
import { docFrom, type PictureDoc } from '../src/doc'
import type { FormatRequest } from '../src/formats/formats.worker'
import type { SaveOptions } from '../src/formats/save-options'
import type { Pixels } from '../src/pixels'
import { pictureFrames } from '../src/index'
import { at, solid } from './harness'

/** an unfiltered RGBA PNG of `p` */
function pngOf(p: Pixels): Uint8Array {
  const header = [
    0,
    0,
    p.width >> 8,
    p.width & 255,
    0,
    0,
    p.height >> 8,
    p.height & 255,
    8,
    6,
    0,
    0,
    0,
  ]
  const raw = new Uint8Array((p.width * 4 + 1) * p.height)
  for (let y = 0; y < p.height; y++)
    raw.set(p.data.subarray(y * p.width * 4, (y + 1) * p.width * 4), y * (p.width * 4 + 1) + 1)
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...pngChunk('IHDR', header),
    ...pngChunk('IDAT', new Uint8Array(deflateSync(raw))),
    ...pngChunk('IEND', []),
  ])
}

/** reads a PNG written by pngOf (IDAT data joined, unfiltered RGBA) */
function readPngOf(b: Uint8Array): Pixels {
  let width = 0
  let height = 0
  const idat: Uint8Array[] = []
  for (let at = 8; at + 8 <= b.length;) {
    const n = ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8))
    const data = b.subarray(at + 8, at + 8 + n)
    if (type === 'IHDR') [width, height] = [(data[2]! << 8) | data[3]!, (data[6]! << 8) | data[7]!]
    if (type === 'IDAT') idat.push(data)
    at += 12 + n
  }
  const raw = new Uint8Array(inflateSync(Buffer.concat(idat)))
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    data.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4)
  return { width, height, data }
}

/** a stand-in still WebP: a VP8L chunk with the size and the raw pixels */
const webpOf = (p: Pixels) =>
  riffWebp([
    riffChunk('VP8L', [p.width & 255, p.width >> 8, p.height & 255, p.height >> 8, ...p.data]),
  ])

function readWebpOf(b: Uint8Array): Pixels {
  // after RIFF, size, WEBP: maybe a VP8X (our reader's), then the VP8L
  let at = 12
  while (String.fromCharCode(...b.subarray(at, at + 4)) !== 'VP8L') {
    const n = b[at + 4]! | (b[at + 5]! << 8) | (b[at + 6]! << 16)
    at += 8 + n + (n % 2)
  }
  const d = b.subarray(at + 8)
  const width = d[0]! | (d[1]! << 8)
  const height = d[2]! | (d[3]! << 8)
  return { width, height, data: new Uint8ClampedArray(d.subarray(4, 4 + width * height * 4)) }
}

vi.mock('../src/animation/stills', async (original) => ({
  ...(await original<typeof import('../src/animation/stills')>()),
  decodeStill: async (bytes: Uint8Array, type: string) =>
    type === 'image/png' ? readPngOf(bytes) : readWebpOf(bytes),
  encodeStill: async (p: Pixels, type: string) => (type === 'image/png' ? pngOf(p) : webpOf(p)),
}))

// the format worker's answers, without a worker
vi.mock('../src/formats/run', () => ({
  runFormat: async (request: FormatRequest) => {
    if (request.op === 'decode-gif')
      return (await import('../src/formats/gif-frames')).gifFrames(request.bytes) ?? { still: true }
    if (request.op === 'encode-gif-frames') {
      const { encodeGifFrames } = await import('../src/animation/gif-out')
      return {
        bytes: encodeGifFrames(
          request.frames,
          request.width,
          request.height,
          request.plays,
          request.colors,
          request.dither,
        ),
      }
    }
    if (request.op === 'encode-gif') {
      const { encodeGif } = await import('../src/formats/gif')
      return { bytes: encodeGif(request.layers, request.width, request.height) }
    }
    throw new Error(request.op)
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
})

const RED = [255, 0, 0, 255]
const GREEN = [0, 255, 0, 255]
const BLUE = [0, 0, 255, 255]

const open = async (bytes: Uint8Array, type: string) =>
  docFrom(await decode(new Blob([bytes.slice()], { type })), 'Background')
const save = async (doc: PictureDoc, type: SaveType) =>
  new Uint8Array(await (await encodeLayers(doc.layers, doc.width, doc.height, type)).arrayBuffer())

/** the frames' delays, the loop and the colour of each frame at (0, 0) */
function summary(doc: PictureDoc) {
  const frames = framesOf(doc.layers)
  return {
    delays: frames.map((f) => f.delay),
    loop: framesGroup(doc.layers)?.anim?.loop,
    colours: frames.map((f) => at(f.pixels, 0, 0)),
  }
}

describe('animation formats', () => {
  it('GIF delays and loop survive open, save and open', async () => {
    const gif = GIFEncoder()
    const palette = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255],
    ]
    for (const [i, delay] of [100, 250, 40].entries())
      gif.writeFrame(new Uint8Array(16).fill(i), 4, 4, { palette, delay, repeat: 2 })
    gif.finish()
    const doc = await open(gif.bytes(), 'image/gif')
    const first = summary(doc)
    // repeat 2 is three plays
    expect(first).toEqual({ delays: [100, 250, 40], loop: 3, colours: [RED, GREEN, BLUE] })
    expect(framesGroup(doc.layers)!.folded).toBe(true)
    const again = await open(await save(doc, 'image/gif'), 'image/gif')
    expect(summary(again)).toEqual(first)
    // forever and once
    setLoop(again, 0)
    expect(summary(await open(await save(again, 'image/gif'), 'image/gif')).loop).toBe(0)
    setLoop(again, 1)
    const once = await save(again, 'image/gif')
    expect(Buffer.from(once).includes('NETSCAPE2.0')).toBe(false)
    expect(summary(await open(once, 'image/gif')).loop).toBe(1)
  })

  it('APNG delays and loop survive open, save and open', async () => {
    const file = writeApng(
      [
        { png: pngOf(solid(4, 3, RED)), delay: 70 },
        { png: pngOf(solid(4, 3, GREEN)), delay: 300 },
        { png: pngOf(solid(4, 3, BLUE)), delay: 1000 },
      ],
      2,
    )
    const doc = await open(file, 'image/png')
    expect([doc.width, doc.height]).toEqual([4, 3])
    const first = summary(doc)
    expect(first).toEqual({ delays: [70, 300, 1000], loop: 2, colours: [RED, GREEN, BLUE] })
    const saved = await save(doc, 'image/png')
    expect(Buffer.from(saved).includes('acTL')).toBe(true)
    expect(summary(await open(saved, 'image/png'))).toEqual(first)
  })

  it('animated WebP delays and loop survive open, save and open', async () => {
    const file = writeAnimatedWebp(
      [
        { webp: webpOf(solid(4, 2, BLUE)), delay: 120 },
        { webp: webpOf(solid(4, 2, RED)), delay: 60 },
      ],
      4,
      2,
      0,
    )
    const doc = await open(file, 'image/webp')
    const first = summary(doc)
    expect(first).toEqual({ delays: [120, 60], loop: 0, colours: [BLUE, RED] })
    const saved = await save(doc, 'image/webp')
    expect(summary(await open(saved, 'image/webp'))).toEqual(first)
  })

  it('the APNG reader composes offsets, blend and dispose', async () => {
    const { apngFrames } = await import('../src/animation/apng')
    const fctl = (
      seq: number,
      w: number,
      h: number,
      x: number,
      y: number,
      dispose: number,
      blend: number,
    ) =>
      pngChunk('fcTL', [
        0,
        0,
        0,
        seq,
        0,
        0,
        0,
        w,
        0,
        0,
        0,
        h,
        0,
        0,
        0,
        x,
        0,
        0,
        0,
        y,
        0,
        50,
        3,
        232,
        dispose,
        blend,
      ])
    const idat = (p: Pixels) => readChunk(pngOf(p), 'IDAT')
    const fdat = (seq: number, p: Pixels) => pngChunk('fdAT', [0, 0, 0, seq, ...idat(p)])
    const half = solid(2, 2, [0, 0, 255, 128])
    const file = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...pngChunk('IHDR', [0, 0, 0, 4, 0, 0, 0, 4, 8, 6, 0, 0, 0]),
      ...pngChunk('acTL', [0, 0, 0, 4, 0, 0, 0, 0]),
      // 0: the whole red picture (the default image), kept
      ...fctl(0, 4, 4, 0, 0, 0, 0),
      ...pngChunk('IDAT', idat(solid(4, 4, RED))),
      // 1: half-transparent blue over the lower right, then cleared
      ...fctl(1, 2, 2, 2, 2, 1, 1),
      ...fdat(2, half),
      // 2: green at the top left, then the canvas as before it
      ...fctl(3, 1, 1, 0, 0, 2, 0),
      ...fdat(4, solid(1, 1, GREEN)),
      // 3: transparent at the top right, replacing (no blend)
      ...fctl(5, 1, 1, 3, 0, 0, 0),
      ...fdat(6, solid(1, 1, [0, 0, 0, 0])),
      ...pngChunk('IEND', []),
    ])
    const got = await apngFrames(file)
    expect([got.width, got.height, got.plays, got.frames.length]).toEqual([4, 4, 0, 4])
    expect(got.frames.map((f) => f.delay)).toEqual([50, 50, 50, 50])
    const [f0, f1, f2, f3] = got.frames.map((f) => f.pixels)
    expect(at(f0!, 3, 3)).toEqual(RED)
    // blue at alpha 128 over red
    expect(at(f1!, 3, 3)).toEqual([127, 0, 128, 255])
    expect(at(f1!, 0, 0)).toEqual(RED)
    // the lower right was cleared after frame 1
    expect(at(f2!, 3, 3)).toEqual([0, 0, 0, 0])
    expect(at(f2!, 0, 0)).toEqual(GREEN)
    // frame 2's green was taken back; frame 3 replaced the top right
    expect(at(f3!, 0, 0)).toEqual(RED)
    expect(at(f3!, 3, 0)).toEqual([0, 0, 0, 0])
    expect(at(f3!, 2, 0)).toEqual(RED)
  })

  it('the WebP reader composes offsets, blend and dispose', async () => {
    const { webpFrames } = await import('../src/animation/webp-anim')
    const le24 = (n: number) => [n & 255, (n >> 8) & 255, n >> 16]
    const anmf = (p: Pixels, x: number, y: number, flags: number) =>
      riffChunk('ANMF', [
        ...le24(x / 2),
        ...le24(y / 2),
        ...le24(p.width - 1),
        ...le24(p.height - 1),
        ...le24(80),
        flags,
        ...riffChunk('VP8L', [p.width, 0, p.height, 0, ...p.data]),
      ])
    const file = riffWebp([
      riffChunk('VP8X', [0x12, 0, 0, 0, ...le24(3), ...le24(3)]),
      riffChunk('ANIM', [0, 0, 0, 0, 5, 0]),
      // red, no blending, kept
      anmf(solid(4, 4, RED), 0, 0, 0x02),
      // half-transparent blue blended over the lower right, then cleared
      anmf(solid(2, 2, [0, 0, 255, 128]), 2, 2, 0x01),
      // transparent at the top left, no blending: it replaces
      anmf(solid(2, 2, [0, 0, 0, 0]), 0, 0, 0x02),
    ])
    const got = await webpFrames(file)
    expect([got.width, got.height, got.plays, got.frames.length]).toEqual([4, 4, 5, 3])
    expect(got.frames.map((f) => f.delay)).toEqual([80, 80, 80])
    const [f0, f1, f2] = got.frames.map((f) => f.pixels)
    expect(at(f0!, 3, 3)).toEqual(RED)
    expect(at(f1!, 3, 3)).toEqual([127, 0, 128, 255])
    expect(at(f2!, 3, 3)).toEqual([0, 0, 0, 0])
    expect(at(f2!, 0, 0)).toEqual([0, 0, 0, 0])
    expect(at(f2!, 3, 0)).toEqual(RED)
  })

  it('a still PNG and a still WebP open as before', async () => {
    // the browser's decoder as a stub; the animation readers are never asked
    vi.stubGlobal('createImageBitmap', async () => ({ width: 2, height: 2, close() {} }))
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            drawImage() {},
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              data: new Uint8ClampedArray(w * h * 4),
            }),
          }
        }
      },
    )
    const png = await decode(new Blob([pngOf(solid(2, 2, RED)).slice()], { type: 'image/png' }))
    expect([png.type, png.layers]).toEqual(['image/png', undefined])
    const webp = await decode(new Blob([webpOf(solid(2, 2, RED)).slice()], { type: 'image/webp' }))
    expect([webp.type, webp.layers]).toEqual(['image/webp', undefined])
    // a VP8X WebP without the animation flag is still too
    const flagless = riffWebp([
      riffChunk('VP8X', [0x10, 0, 0, 0, 1, 0, 0, 1, 0, 0]),
      riffChunk('VP8L', [2, 0, 2, 0]),
    ])
    expect(
      (await decode(new Blob([flagless.slice()], { type: 'image/webp' }))).layers,
    ).toBeUndefined()
  })

  it('a layer outside the Frames group appears in every frame of the GIF', async () => {
    const gif = GIFEncoder()
    const palette = [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 0],
    ]
    // two frames, each red or green on the left half, transparent on the right
    for (const c of [0, 1])
      gif.writeFrame(
        Uint8Array.from({ length: 16 }, (_, i) => (i % 4 < 2 ? c : 2)),
        4,
        4,
        { palette, delay: 100, transparent: true, transparentIndex: 2, dispose: 2 },
      )
    gif.finish()
    const doc = await open(gif.bytes(), 'image/gif')
    // a white background below the Frames group, shared by both frames
    doc.addLayer(solid(4, 4, [255, 255, 255, 255]), 'bg', 'newLayer', 0)
    const again = await open(await save(doc, 'image/gif'), 'image/gif')
    const frames = framesOf(again.layers)
    expect(frames.map((f) => [at(f.pixels, 0, 0), at(f.pixels, 3, 0)])).toEqual([
      [RED, [255, 255, 255, 255]],
      [GREEN, [255, 255, 255, 255]],
    ])
  })

  it("an animation's GIF takes the save options' frame delay and colours", async () => {
    const gif = GIFEncoder()
    const palette = [
      [255, 0, 0],
      [0, 255, 0],
    ]
    for (const [i, delay] of [100, 250].entries())
      gif.writeFrame(new Uint8Array(16).fill(i), 4, 4, { palette, delay, repeat: 0 })
    gif.finish()
    const doc = await open(gif.bytes(), 'image/gif')
    const saved = async (options: SaveOptions) =>
      open(
        new Uint8Array(
          await (await encodeLayers(doc.layers, 4, 4, 'image/gif', options)).arrayBuffer(),
        ),
        'image/gif',
      )
    // Use original timing (the default) keeps each frame's delay; off, every frame takes the Frame delay
    expect(summary(await saved({ original: true, delay: 300 })).delays).toEqual([100, 250])
    expect(summary(await saved({ original: false, delay: 300 })).delays).toEqual([300, 300])
    // fewer colours still keep two plain colours exact
    expect(summary(await saved({ colors: 16 })).colours).toEqual([RED, GREEN])
  })

  it("another editor's video export reads an animated picture's whole frames", async () => {
    const dataUrl = (b: Uint8Array, type: string) =>
      `data:${type};base64,${Buffer.from(b).toString('base64')}`
    const apng = writeApng(
      [
        { png: pngOf(solid(2, 2, RED)), delay: 80 },
        { png: pngOf(solid(2, 2, GREEN)), delay: 200 },
      ],
      0,
    )
    const read = await pictureFrames(dataUrl(apng, 'image/png'))
    expect(
      read && {
        plays: read.plays,
        delays: read.frames.map((f) => f.delay),
        colours: read.frames.map((f) => at(f.pixels, 0, 0)),
      },
    ).toEqual({
      plays: 0,
      delays: [80, 200],
      colours: [RED, GREEN],
    })
    const gif = GIFEncoder()
    for (const i of [0, 1])
      gif.writeFrame(new Uint8Array(4).fill(i), 2, 2, {
        palette: [
          [0, 0, 255],
          [255, 0, 0],
        ],
        delay: 50,
        repeat: 1,
      })
    gif.finish()
    expect((await pictureFrames(dataUrl(gif.bytes(), 'image/gif')))?.plays).toBe(2)
    // a still picture is told by its first bytes, without decoding it (Node could not)
    expect(await pictureFrames(dataUrl(pngOf(solid(2, 2, RED)), 'image/png'))).toBeNull()
  })
})

/** a PNG's first chunk of `type`, its data */
function readChunk(b: Uint8Array, type: string): Uint8Array {
  for (let at = 8; at + 8 <= b.length;) {
    const n = ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0
    if (String.fromCharCode(...b.subarray(at + 4, at + 8)) === type)
      return b.subarray(at + 8, at + 8 + n)
    at += 12 + n
  }
  throw new Error(type)
}
