// SPDX-License-Identifier: Apache-2.0
// Batch images (docs/spec/conversions.md, 4): plan the size, convert several files at once
// through injected codecs, name the outputs, skip what cannot be read, honour Cancel and
// pack one ZIP (stored, the pictures are compressed already).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import {
  batchOutput,
  convertPictures,
  pictureCodec,
  plannedSize,
  type BatchCodec,
} from '../src/batch/batch'
import type { PictureFormat } from '../src/convert'

vi.mock('../src/formats/run', async () => ({
  runFormat: (await import('../src/formats/formats.worker')).answer,
}))

/** a fake picture file: its text is "W×H" (or anything else, which cannot be read) */
const file = (name: string, text: string, type = '') => new File([text], name, { type })

const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  gif: 'image/gif',
  psd: 'image/vnd.adobe.photoshop',
  svg: 'image/svg+xml',
}

/** codecs without a canvas: decode reads "W×H", encode writes "format w×h q" */
function fakeCodec(onDecode?: (name: string) => void) {
  const codec = {
    decode: vi.fn(async (f: File) => {
      onDecode?.(f.name)
      const m = /^(\d+)x(\d+)$/.exec(await f.text())
      if (!m) throw new Error('not a picture')
      const width = Number(m[1])
      const height = Number(m[2])
      return {
        pixels: { width, height, data: new Uint8ClampedArray(width * height * 4) },
        type: TYPES[f.name.split('.').pop()!] ?? '',
      }
    }),
    resize: vi.fn((_p, width: number, height: number) => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    })),
    encode: vi.fn(
      async (p, format: PictureFormat, quality?: number) =>
        new Blob([`${format} ${p.width}x${p.height} ${quality ?? '-'}`]),
    ),
  } satisfies BatchCodec
  return codec
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('batch pictures', () => {
  it('several pictures convert to the chosen format into one ZIP', async () => {
    const codec = fakeCodec()
    const files = [file('a.png', '40x20'), file('b.jpg', '10x10'), file('a.gif', '8x8')]
    const progress: string[] = []
    const result = await convertPictures(
      files,
      {
        target: 'webp',
        quality: 75,
        resize: { mode: 'none' },
        progress: (n, total) => progress.push(`${n}/${total}`),
      },
      codec,
    )
    expect(progress).toEqual(['1/3', '2/3', '3/3'])
    expect(result.canceled).toBe(false)
    expect(result.skipped).toEqual([])
    // the new extension, de-duplicated
    expect(result.files.map((f) => f.name)).toEqual(['a.webp', 'b.webp', 'a-2.webp'])
    expect(result.files.every((f) => f.mimeType === 'image/webp')).toBe(true)
    expect(text(result.files[0]!.bytes)).toBe('webp 40x20 75')
    expect(codec.resize).not.toHaveBeenCalled()

    const zip = (await batchOutput(result.files))!
    expect(zip.name).toBe('images.zip')
    expect(zip.mimeType).toBe('application/zip')
    const entries = unzipSync(zip.bytes)
    expect(Object.keys(entries)).toEqual(['a.webp', 'b.webp', 'a-2.webp'])
    expect(text(entries['b.webp']!)).toBe('webp 10x10 75')
    // stored, not deflated: the local header's compression method is 0
    expect(zip.bytes[8] | (zip.bytes[9]! << 8)).toBe(0)

    // a single result is exported as itself
    expect(await batchOutput(result.files.slice(1, 2))).toBe(result.files[1])
    expect(await batchOutput([])).toBeNull()

    // Keep: each file in its own format (its own extension), else PNG; the quality only
    // where the format has one (compress only)
    const kept = await convertPictures(
      [file('c.png', '4x4'), file('d.jpeg', '4x4'), file('e.svg', '4x4'), file('f.psd', '4x4')],
      { target: 'keep', quality: 50, resize: { mode: 'none' } },
      codec,
    )
    expect(kept.files.map((f) => f.name)).toEqual(['c.png', 'd.jpeg', 'e.png', 'f.psd'])
    expect(kept.files.map((f) => text(f.bytes))).toEqual([
      'png 4x4 -',
      'jpeg 4x4 50',
      'png 4x4 -',
      'psd 4x4 -',
    ])
    // a format this browser cannot write is kept as PNG
    const noWebp = await convertPictures(
      [file('g.webp', '4x4', 'image/webp')],
      { target: 'keep', resize: { mode: 'none' }, writes: (f) => f !== 'webp' },
      codec,
    )
    expect(noWebp.files.map((f) => f.name)).toEqual(['g.png'])
  })

  it('fit within never enlarges and keeps proportions', async () => {
    expect(plannedSize(4000, 2000, { mode: 'fit', width: 1000, height: 1000 })).toEqual({
      width: 1000,
      height: 500,
    })
    expect(plannedSize(300, 900, { mode: 'fit', width: 200, height: 200 })).toEqual({
      width: 67,
      height: 200,
    })
    expect(plannedSize(400, 200, { mode: 'fit', width: 1000, height: 1000 })).toEqual({
      width: 400,
      height: 200,
    })
    expect(plannedSize(400, 200, { mode: 'fit', width: 4000, height: 100 })).toEqual({
      width: 200,
      height: 100,
    })
    expect(plannedSize(1000, 1, { mode: 'fit', width: 10, height: 10 })).toEqual({
      width: 10,
      height: 1,
    })
    expect(plannedSize(41, 21, { mode: 'percent', percent: 50 })).toEqual({ width: 21, height: 11 })
    expect(plannedSize(41, 21, { mode: 'percent', percent: 200 })).toEqual({
      width: 82,
      height: 42,
    })
    expect(plannedSize(41, 21, { mode: 'none' })).toEqual({ width: 41, height: 21 })

    const codec = fakeCodec()
    const result = await convertPictures(
      [file('big.png', '800x400'), file('small.png', '100x50')],
      { target: 'png', resize: { mode: 'fit', width: 200, height: 200 } },
      codec,
    )
    expect(result.files.map((f) => text(f.bytes))).toEqual(['png 200x100 -', 'png 100x50 -'])
    // the small one is not touched
    expect(codec.resize).toHaveBeenCalledTimes(1)
  })

  it('an unreadable file is skipped and reported', async () => {
    const codec = fakeCodec()
    const result = await convertPictures(
      [file('bad.png', 'garbage'), file('ok.png', '2x2')],
      {
        target: 'jpeg',
        resize: { mode: 'none' },
        reason: (error) => `why: ${(error as Error).message}`,
      },
      codec,
    )
    expect(result.skipped).toEqual([{ name: 'bad.png', reason: 'why: not a picture' }])
    expect(result.files.map((f) => f.name)).toEqual(['ok.jpg'])
    // a file that cannot be written is skipped too
    codec.encode.mockRejectedValueOnce(
      Object.assign(new Error('no WebP here'), { name: 'WebpUnsupported' }),
    )
    const failed = await convertPictures(
      [file('x.png', '2x2')],
      { target: 'webp', resize: { mode: 'none' } },
      codec,
    )
    expect(failed.files).toEqual([])
    expect(failed.skipped).toEqual([{ name: 'x.png', reason: 'no WebP here' }])
    // the one result is exported as itself
    expect((await batchOutput(result.files))!.name).toBe('ok.jpg')
  })

  it('pictures convert in parallel up to the limit and come back in input order', async () => {
    let running = 0
    let most = 0
    const codec = fakeCodec()
    const decode = codec.decode.getMockImplementation()!
    codec.decode.mockImplementation(async (f: File) => {
      most = Math.max(most, ++running)
      // the first files take longest, so they finish last
      await new Promise((done) => setTimeout(done, 40 - Number(f.name.split('.')[0]) * 5))
      running--
      return decode(f)
    })
    const names = ['1.png', '2.png', '3.png', '4.png', '5.png', '6.png']
    const progress: number[] = []
    const result = await convertPictures(
      names.map((n) => file(n, n === '3.png' ? 'garbage' : '4x4')),
      {
        target: 'jpeg',
        resize: { mode: 'none' },
        concurrency: 3,
        progress: (n) => progress.push(n),
      },
      codec,
    )
    expect(most).toBe(3)
    expect(progress).toEqual([1, 2, 3, 4, 5, 6])
    // one unreadable picture does not stop the others
    expect(result.skipped).toEqual([{ name: '3.png', reason: 'not a picture' }])
    expect(result.files.map((f) => f.name)).toEqual(['1.jpg', '2.jpg', '4.jpg', '5.jpg', '6.jpg'])
  })

  it('a picture over the bytes budget converts alone', async () => {
    let running = 0
    const beside: Record<string, number> = {}
    const codec = fakeCodec()
    codec.decode.mockImplementation(async (f: File) => {
      beside[f.name] = ++running
      await new Promise((done) => setTimeout(done, 10))
      running--
      return { pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) }, type: 'image/png' }
    })
    const big = new File([new Uint8Array(65 * 2 ** 20)], 'big.psd')
    await convertPictures(
      [file('1.png', '1x1'), big, file('2.png', '1x1'), file('3.png', '1x1')],
      { target: 'png', resize: { mode: 'none' }, concurrency: 4 },
      codec,
    )
    // the layered PSD waits until nothing runs, and nothing starts beside it
    expect(beside['big.psd']).toBe(1)
    expect(beside['2.png']).toBe(1)
  })

  it('Cancel stops after the current file', async () => {
    const cancel = new AbortController()
    const codec = fakeCodec((name) => {
      if (name === '2.png') cancel.abort()
    })
    const files = ['1.png', '2.png', '3.png', '4.png'].map((n) => file(n, '2x2'))
    const progress: number[] = []
    const result = await convertPictures(
      files,
      {
        target: 'png',
        resize: { mode: 'none' },
        signal: cancel.signal,
        progress: (n) => progress.push(n),
        concurrency: 2,
      },
      codec,
    )
    // the running files still finish; nothing after them starts
    expect(result.canceled).toBe(true)
    expect(result.files.map((f) => f.name)).toEqual(['1.png', '2.png'])
    expect(codec.decode).toHaveBeenCalledTimes(2)
    expect(progress).toEqual([1, 2])
  })
})

it('one picture of an animated GIF is told as such', async () => {
  const gif = resolve(__dirname, '../../../e2e/fixtures/conversion-matrix/viewers/anim.gif')
  const codec = { ...pictureCodec, encode: async () => new Blob(['png']) }
  const options = { target: 'png', resize: { mode: 'none' } } as const
  const { files, skipped } = await convertPictures(
    [new File([readFileSync(gif)], 'a.gif', { type: 'image/gif' })],
    options,
    codec,
  )
  expect(skipped).toEqual([])
  expect(files).toMatchObject([{ name: 'a.png', animated: true }])
})
