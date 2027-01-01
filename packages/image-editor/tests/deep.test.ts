// SPDX-License-Identifier: Apache-2.0
// 16 bits a channel (docs/spec/image-editor.md, 16 bits a channel): the reader and writer, and what
// a save keeps.
import UTIF from 'utif2'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { concat, pngChunk } from '@gladoffice/platform/png'
import { readPng16, writePng16, type Rows16 } from '@gladoffice/platform/png16'
import { adjustmentDef, type AdjustSession } from '../src/adjust/registry'
import { autoLevels, openAdjustment } from '../src/adjust/session.svelte'
import { saveBytes } from '../src/codec'
import { PictureDoc } from '../src/doc'
import { resize } from '../src/doc-steps'
import { deepPrint, deepSteps } from '../src/formats/deep'
import { decodeTiff, readTiff16, writeTiff16 } from '../src/formats/tiff'
import { addAdjustmentLayer, addMask, install } from '../src/layers/model'
import type { Pixels } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import type { Box } from '../src/transform'
import { solid } from './harness'
import { icc, iccp } from './file-parts'

vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))

type Channels = Rows16['channels']
const [W, H] = [37, 23]

/** samples that every value and filter meets: a slope, noise and a few flat runs */
const samplesOf = (channels: Channels) =>
  Uint16Array.from({ length: W * H * channels }, (_, i) =>
    i % 7 ? (i * 40503 + (i >> 3) * 977) & 0xffff : 65535 - i,
  )

function written(channels: Channels, make: typeof writePng16, samples = samplesOf(channels)) {
  const out = make(W, H, channels)
  for (let y = 0; y < H; y++) out.row(samples.subarray(y * W * channels, (y + 1) * W * channels))
  return out.end()
}

function read(rows: Rows16 | undefined): number[] {
  const out: number[] = []
  rows!.each((row) => out.push(...row))
  return out
}

/** the file as the editor opens it: 8 bits, from its rows */
function opened(rows: Rows16): Pixels {
  const { width, height, channels } = rows
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const grey = channels < 3
  rows.each((row, y) => {
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 4; c++) {
        const from = c === 3 ? (channels % 2 ? -1 : channels - 1) : grey ? 0 : c
        if (from >= 0) data[(y * width + x) * 4 + c] = Math.round(row[x * channels + from]! / 257)
      }
  })
  return { width, height, data }
}

function docOf(file: Uint8Array): PictureDoc {
  const pixels = opened((file[0] === 0x89 ? readPng16(file) : readTiff16(file))!)
  const doc = new PictureDoc(W, H, pixels)
  const deep = deepPrint(file, pixels)
  if (deep) doc.deep = deep
  install(doc)
  return doc
}

const layer = (doc: PictureDoc, id: string, values?: object) =>
  addAdjustmentLayer(doc, id, { ...adjustmentDef(id)!.defaults(), ...values }, id)

beforeEach(() => {
  // the canvas gives a PNG of 8 bits
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  )
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ putImageData() {}, fillRect() {}, drawImage() {} })
      convertToBlob = async () => {
        const head = pngChunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])
        const png = concat([[0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], head, pngChunk('IEND', [])])
        return new Blob([png.slice()], { type: 'image/png' })
      }
    },
  )
})

describe('files of 16 bits a channel', () => {
  it.each([1, 2, 3, 4] as const)('a PNG of %i channels reads back sample for sample', (n) => {
    expect(read(readPng16(written(n, writePng16)))).toEqual([...samplesOf(n)])
  })

  it.each([1, 2, 3, 4] as const)('a TIFF of %i channels reads back sample for sample', (n) => {
    for (const how of ['none', 'lzw', 'deflate'] as const) {
      const file = written(n, (w, h, c) => writeTiff16(w, h, c, how))
      expect(read(readTiff16(file)), how).toEqual([...samplesOf(n)])
      expect(decodeTiff(file).width).toBe(W)
    }
  })

  it('a TIFF with its low byte first, white at zero or associated alpha is read as it looks', () => {
    const page = (t: object, data: number[]) => {
      const head = new Uint8Array(
        UTIF.encode([
          { t256: [1], t257: [1], t259: [1], t273: [1000], t278: [1], t284: [1], ...t } as never,
        ]),
      )
      const file = new Uint8Array(1000 + data.length)
      file.set(head)
      file.set(data, 1000)
      return file
    }
    const inverted = page({ t258: [16], t262: [0], t277: [1], t279: [2] }, [0x12, 0x34])
    expect(read(readTiff16(inverted))).toEqual([65535 - 0x1234])
    const sixteen = { t258: [16, 16, 16, 16], t262: [2], t277: [4], t279: [8] }
    const associated = page({ ...sixteen, t338: [1] }, [0x20, 0, 0x10, 0, 0, 0, 0x40, 0])
    expect(read(readTiff16(associated))).toEqual([32768, 16384, 0, 0x4000])
    // signed numbers and turned pictures are not read here
    expect(readTiff16(page({ ...sixteen, t339: [2] }, Array(8).fill(0)))).toBeUndefined()
    expect(readTiff16(page({ ...sixteen, t274: [6] }, Array(8).fill(0)))).toBeUndefined()
  })

  it('a PNG cut short is not read to its end', () => {
    const png = written(3, writePng16)
    const cut = concat([
      png.subarray(0, 33),
      pngChunk('IDAT', png.subarray(41, 400)),
      png.subarray(-12),
    ])
    expect(() => read(readPng16(cut))).toThrow()
  })
})

describe('a save of a picture opened with 16 bits a channel', () => {
  it('without an edit of its pixels keeps every sample, also from PNG to TIFF', async () => {
    for (const n of [1, 3] as const) {
      const source = written(n, writePng16)
      const doc = docOf(source)
      expect(read(readPng16(await saveBytes(doc, 'image/png', undefined, source)))).toEqual([
        ...samplesOf(n),
      ])
      expect(read(readTiff16(await saveBytes(doc, 'image/tiff', undefined, source)))).toEqual([
        ...samplesOf(n),
      ])
    }
  })

  it('takes adjustment layers at 16 bits, and at 8 bits the layer shows the same', async () => {
    const source = written(3, writePng16)
    const doc = docOf(source)
    layer(doc, 'invertColors')
    layer(doc, 'levels', {
      channels: [{ black: 10, gamma: 1.4, white: 240, low: 5, high: 250 }].concat(
        Array(3).fill({ black: 0, gamma: 1, white: 255, low: 0, high: 255 }),
      ),
    })
    layer(doc, 'temperatureTint', { temperature: 30, tint: -10 }).opacity = 0.5
    layer(doc, 'desaturate').visible = false
    const out = read(readPng16(await saveBytes(doc, 'image/png', undefined, source)))
    // the formulas, not the canvas
    vi.unstubAllGlobals()
    const shown = doc.flatten().data
    expect(new Set(out).size).toBeGreaterThan(256)
    out.forEach((v, i) => {
      const at = Math.floor(i / 3) * 4 + (i % 3)
      // each layer rounds at 8 bits
      expect(Math.abs(v / 257 - shown[at]!)).toBeLessThan(3)
    })
  })

  it('has 8 bits after an edit of the pixels, another layer or blend mode, a mask of its own, and 16 again after undo', () => {
    const source = written(3, writePng16)
    const edits: ((doc: PictureDoc) => void)[] = [
      (doc) => doc.edit('fill' as never, (p) => (p.data[40]! ^= 1)),
      (doc) => addMask(doc, 0),
      (doc) => doc.addLayer(solid(W, H, [0, 0, 0, 9]), 'a'),
      (doc) => (layer(doc, 'levels').blend = 'multiply'),
    ]
    for (const edit of edits) {
      const doc = docOf(source)
      expect(deepSteps(doc)).toBeDefined()
      edit(doc)
      expect(deepSteps(doc)).toBeUndefined()
      while (doc.history.canUndo) doc.undo()
      expect(deepSteps(doc)).toBeDefined()
    }
  })

  it('has 8 bits where the browser converts the colours, and where the samples are not those shown', async () => {
    const plain = written(3, writePng16)
    const pixels = opened(readPng16(plain)!)
    const withChunk = (chunk: Uint8Array) =>
      concat([plain.subarray(0, 33), chunk, plain.subarray(33)])
    expect(deepPrint(withChunk(iccp(icc('srgb'))), pixels)).toBeDefined()
    expect(deepPrint(withChunk(iccp(icc('p3'))), pixels)).toBeUndefined()
    expect(deepPrint(withChunk(pngChunk('gAMA', [0, 1, 134, 160])), pixels)).toBeUndefined()
    expect(deepPrint(withChunk(pngChunk('cICP', [9, 16, 0, 1])), pixels)).toBeUndefined()
    // the command line takes them as stored, and keeps the profile
    expect(deepPrint(withChunk(iccp(icc('p3'))), pixels, true)).toBeDefined()
    const doc = docOf(plain)
    const other = written(
      3,
      writePng16,
      samplesOf(3).map((v) => 65535 - v),
    )
    expect((await saveBytes(doc, 'image/png', undefined, other))[24]).toBe(8)
  })

  it('has 8 bits once turned, also where no 8-bit pixel changed', () => {
    const doc = docOf(
      written(
        1,
        writePng16,
        new Uint16Array(W * H).map((_, i) => i % 100),
      ),
    )
    const { data } = doc.layers[0]!.pixels
    resize(doc, W, H, (p) => ({ ...p, data: data.slice() }), 'flipH')
    expect(deepSteps(doc)).toBeUndefined()
    doc.undo()
    expect(deepSteps(doc)).toBeDefined()
  })

  it('a menu adjustment goes in as a layer with the selection as its mask, Threshold on the pixels', async () => {
    const doc = docOf(written(3, writePng16))
    doc.selection = new Uint8Array(W * H).fill(255, 0, 90)
    const ctx = { doc, t: (key: string) => key, notice: vi.fn() } as unknown as ToolContext
    await openAdjustment(ctx, 'desaturate')
    expect(doc.layers).toHaveLength(2)
    expect(doc.layers[1]!.mask!.pixels.data[0]).toBe(255)
    expect(doc.layers[1]!.mask!.pixels.data[90 * 4]).toBe(0)
    expect(deepSteps(doc)).toBeDefined()
    doc.active = 0
    const dialog = vi.fn()
    await openAdjustment({ ...ctx, dialog } as unknown as ToolContext, 'threshold')
    expect(dialog).toHaveBeenCalled()
    expect(doc.layers).toHaveLength(2)
  })

  it('a menu adjustment previews without a step: OK is one, Cancel keeps Redo, Preview off shows the picture', async () => {
    // the formulas, not the canvas
    vi.unstubAllGlobals()
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => (f(0), 1))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const doc = docOf(written(3, writePng16))
    // an earlier adjustment is the active layer: the new one shows over it
    layer(doc, 'invertColors')
    const picture = [...doc.flatten().data]
    doc.addLayer(solid(W, H, [9, 9, 9, 255]), 'a')
    doc.undo()
    const steps = doc.history.steps.length
    let shown: number[] = []
    let session!: AdjustSession
    const ctx = {
      doc,
      t: (key: string) => key,
      enqueue: async (command: () => unknown) => command(),
      recomposite: (_: unknown, source = (box: Box) => doc.flattenBox(box)) =>
        (shown = [...source([0, 0, W, H]).data]),
      dialog: (_: unknown, props: { session: AdjustSession }) => (session = props.session),
    } as unknown as ToolContext
    const open = () => openAdjustment(ctx, 'hueSaturation')
    const values = { hue: 0, saturation: -100, lightness: 0 }

    await open()
    session.show(values)
    const adjusted = shown
    expect(adjusted).not.toEqual(picture)
    session.preview = false
    session.show(values)
    expect(shown).toEqual(picture)
    session.cancel()
    expect(shown).toEqual(picture)
    expect(doc.history.steps).toHaveLength(steps)
    expect(doc.history.canRedo).toBe(true)

    await open()
    session.show(values)
    session.ok(values)
    await Promise.resolve()
    expect(doc.layers.map((l) => l.adjustment?.id)).toEqual([
      undefined,
      'invertColors',
      'hueSaturation',
    ])
    expect([...doc.flatten().data]).toEqual(adjusted)
    expect(deepSteps(doc)).toBeDefined()
    doc.undo()
    expect([...doc.flatten().data]).toEqual(picture)
    expect(doc.layers).toHaveLength(2)
  })

  it('Auto Tone goes in as a Levels layer, and on the pixels once they have 8 bits', async () => {
    const doc = docOf(written(3, writePng16))
    doc.layers[0]!.pixels.data.fill(90, 0, 400)
    doc.deep = deepPrint(written(3, writePng16), doc.layers[0]!.pixels)!
    const ctx = { doc, t: (key: string) => key, notice: vi.fn() } as unknown as ToolContext
    await autoLevels(ctx, 'autoTone')
    expect(doc.layers.map((l) => l.kind)).toEqual([undefined, 'adjustment'])
    expect(deepSteps(doc)).toBeDefined()
    doc.undo()
    doc.addLayer(solid(W, H, [60, 90, 120, 255]), 'a')
    await autoLevels(ctx, 'autoTone')
    expect(doc.layers).toHaveLength(2)
  })

  it('keeps no colour under transparent pixels', async () => {
    const samples = samplesOf(4)
    samples[3] = 0
    const source = written(4, writePng16, samples)
    const out = read(readPng16(await saveBytes(docOf(source), 'image/png', undefined, source)))
    expect(out.slice(0, 4)).toEqual([0, 0, 0, 0])
    expect(out.slice(4)).toEqual([...samples.subarray(4)])
  })
})
