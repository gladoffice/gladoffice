// SPDX-License-Identifier: Apache-2.0
// The Font viewer's readers and writers (docs/spec/viewers.md, Font).
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { loadFontkit } from '@gladoffice/pdf-text'
import { decompress } from 'woff2-encoder'
import { beforeAll, expect, test, vi } from 'vitest'
import { groupByBlock, scriptsOf } from '../src/blocks'
import { fontFile } from '../src/load'
import { collectionCount, collectionFace, collectionNames, readFont, tables } from '../src/sfnt'
import { woffToSfnt } from '../src/woff'
import { collectionOf } from './collection'
import { sfntToWoff2 } from '../src/woff2-write'

const HOSTED = join(import.meta.dirname, '..', '..', 'fonts', 'hosted')
const hosted = (path: string) => new Uint8Array(readFileSync(join(HOSTED, path)))

let mono: Uint8Array
let variable: Uint8Array
beforeAll(async () => {
  // fonts already in the repository, made TrueType by Google's own WOFF2 decoder
  mono = new Uint8Array(await decompress(hosted('robotomono/b81cd55177300649.woff2')))
  variable = new Uint8Array(await decompress(hosted('murecho/a8ea041631545791.woff2')))
})

/** the tables of two fonts agree, but for head's checksum adjustment */
function expectSameTables(a: Uint8Array, b: Uint8Array) {
  const [ta, tb] = [tables(a), tables(b)]
  expect([...ta.keys()].sort()).toEqual([...tb.keys()].sort())
  for (const [tag, bytes] of ta) {
    const other = tb.get(tag)!
    if (tag === 'head') {
      expect(Buffer.from(bytes.subarray(12)).equals(Buffer.from(other.subarray(12))), tag).toBe(
        true,
      )
      expect(Buffer.from(bytes.subarray(0, 8)).equals(Buffer.from(other.subarray(0, 8))), tag).toBe(
        true,
      )
    } else expect(Buffer.from(bytes).equals(Buffer.from(other)), tag).toBe(true)
  }
}

test('the name table gives family, style and version', async () => {
  const info = readFont(mono)
  const fontkit = await loadFontkit()
  const reference = fontkit.create(mono) as unknown as {
    familyName: string
    subfamilyName: string
    version: string
    numGlyphs: number
    unitsPerEm: number
  }
  expect(info.family).toBe('Roboto Mono')
  expect(info.family).toBe(reference.familyName)
  expect(info.style).toBe(reference.subfamilyName)
  expect(info.version).not.toBe('')
  expect(reference.version).toContain(info.version)
  expect(info.glyphCount).toBe(reference.numGlyphs)
  expect(info.unitsPerEm).toBe(reference.unitsPerEm)
  expect(info.cff).toBe(false)
})

test('the cmap lists every mapped character', async () => {
  const info = readFont(mono)
  const fontkit = await loadFontkit()
  const reference = (fontkit.create(mono) as unknown as { characterSet: number[] }).characterSet
  // fontkit counts format 4's closing 0xFFFF segment, which maps to no glyph
  const expected = [...new Set(reference)].filter((c) => c !== 0xffff).sort((a, b) => a - b)
  expect(info.chars).toEqual(expected)
  expect(info.chars).toContain(0x41)
  const groups = groupByBlock(info.chars)
  expect(groups[0]!.block.name).toBe('Basic Latin')
  expect(groups.flatMap((g) => g.chars)).toHaveLength(info.chars.length)
  expect(scriptsOf(info.chars)).toContain('Latin')
  // a CJK font's characters fall in CJK blocks
  expect(scriptsOf(readFont(variable).chars).some((s) => s === 'Han' || s === 'Hiragana')).toBe(
    true,
  )
})

test('a variable font lists its axes', () => {
  const axes = readFont(variable).axes
  expect(axes.length).toBeGreaterThan(0)
  const weight = axes.find((a) => a.tag === 'wght')!
  expect(weight.name).toBe('Weight')
  expect(weight.min).toBeLessThan(weight.max)
  expect(weight.default).toBeGreaterThanOrEqual(weight.min)
  expect(weight.default).toBeLessThanOrEqual(weight.max)
})

/** a WOFF 1.0 of the sfnt, every table deflated */
function woff(sfnt: Uint8Array): Uint8Array {
  const t = tables(sfnt)
  const entries = [...t].map(([tag, bytes]) => {
    const packed = new Uint8Array(deflateSync(bytes))
    return { tag, bytes, data: packed.length < bytes.length ? packed : bytes }
  })
  let size = 44 + 20 * entries.length
  const offsets = entries.map((e) => {
    const at = size
    size += (e.data.length + 3) & ~3
    return at
  })
  const out = new Uint8Array(size)
  const view = new DataView(out.buffer)
  out.set([0x77, 0x4f, 0x46, 0x46])
  view.setUint32(4, new DataView(sfnt.buffer, sfnt.byteOffset).getUint32(0))
  view.setUint32(8, size)
  view.setUint16(12, entries.length)
  entries.forEach((e, i) => {
    const at = 44 + i * 20
    for (let k = 0; k < 4; k++) out[at + k] = e.tag.charCodeAt(k)
    view.setUint32(at + 4, offsets[i]!)
    view.setUint32(at + 8, e.data.length)
    view.setUint32(at + 12, e.bytes.length)
    out.set(e.data, offsets[i]!)
  })
  return out
}

test('a WOFF unwraps to the same tables', async () => {
  const unwrapped = await woffToSfnt(woff(mono))
  expectSameTables(unwrapped, mono)
  const file = await fontFile(woff(mono))
  expect(file.format).toBe('woff')
  expect(readFont(file.sfnt).family).toBe('Roboto Mono')
})

test('Save As WOFF2 runs a step at a time: other tasks run meanwhile', async () => {
  // a font of one table, 500 KB of noise: the most steps for its size
  const noise = new Uint8Array(randomBytes(500_000))
  const sfnt = new Uint8Array(28 + noise.length)
  const view = new DataView(sfnt.buffer)
  view.setUint32(0, 0x00010000)
  view.setUint16(4, 1)
  sfnt.set(new TextEncoder().encode('glyf'), 12)
  view.setUint32(20, 28)
  view.setUint32(24, noise.length)
  sfnt.set(noise, 28)
  let now = 0
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
  let tasks = 0
  let running = true
  const other = () => {
    tasks++
    if (running) setImmediate(other)
  }
  setImmediate(other)
  await sfntToWoff2(sfnt)
  running = false
  clock.mockRestore()
  expect(tasks).toBeGreaterThan(100)
})

test('Save As WOFF2 decodes back to the same sfnt', async () => {
  for (const sfnt of [mono, variable]) {
    const woff2 = await sfntToWoff2(sfnt)
    expect(woff2.length).toBeLessThan(sfnt.length)
    // Google's decoder, and the repository's own, as the viewer opens a WOFF2
    expectSameTables(new Uint8Array(await decompress(woff2)), sfnt)
    const opened = await fontFile(woff2)
    expect(opened.format).toBe('woff2')
    expectSameTables(opened.sfnt, sfnt)
  }
})

test('a WOFF table that inflates past its stated length is refused without holding it', async () => {
  // one table stating one byte more than its packed size, whose zlib data inflates to 512 MB
  const { createDeflate } = await import('node:zlib')
  const deflate = createDeflate({ level: 9 })
  const parts: Buffer[] = []
  deflate.on('data', (chunk: Buffer) => parts.push(chunk))
  const done = new Promise((resolve) => deflate.on('end', resolve))
  const block = Buffer.alloc(1 << 20)
  for (let i = 0; i < 512; i++)
    if (!deflate.write(block)) await new Promise((r) => deflate.once('drain', r))
  deflate.end()
  await done
  const packed = Buffer.concat(parts)
  const woff = new Uint8Array(44 + 20 + packed.length)
  const view = new DataView(woff.buffer)
  woff.set(new TextEncoder().encode('wOFF'), 0)
  view.setUint32(4, 0x00010000)
  view.setUint32(8, woff.length)
  view.setUint16(12, 1)
  woff.set(new TextEncoder().encode('glyf'), 44)
  view.setUint32(48, 64)
  view.setUint32(52, packed.length)
  view.setUint32(56, packed.length + 1)
  woff.set(packed, 64)
  // the peak while it inflates (the stream yields, so a timer sees it)
  const base = process.memoryUsage().rss
  let peak = 0
  const watch = setInterval(() => {
    peak = Math.max(peak, process.memoryUsage().rss - base)
  }, 2)
  await expect(woffToSfnt(woff)).rejects.toThrow(/corrupt/)
  clearInterval(watch)
  expect(peak).toBeLessThan(64 * 1024 * 1024)
  // and a font that states 4 GB of tables is refused before anything is inflated
  view.setUint32(56, 0xffffffff)
  await expect(woffToSfnt(woff)).rejects.toThrow(/corrupt/)
}, 60_000)

test('a font collection opens as its first face and lists every face', async () => {
  const ttc = collectionOf([mono, variable])
  const file = await fontFile(ttc)
  expect(file.format).toBe('collection')
  // the first face stands alone: the same tables as the font it came from
  expectSameTables(file.sfnt, mono)
  const first = readFont(file.sfnt)
  expect(first.family).toBe(readFont(mono).family)
  expect(file.faces).toEqual(
    [mono, variable].map((font) => ({
      family: readFont(font).family,
      style: readFont(font).style,
    })),
  )
})

test("a collection's faces are named without writing them out", () => {
  const ttc = collectionOf([mono, variable])
  expect(collectionNames(ttc)).toEqual(
    [mono, variable].map((font) => ({
      family: readFont(font).family,
      style: readFont(font).style,
    })),
  )
})

test('one face of a collection is written out without the others', () => {
  const ttc = collectionOf([mono, variable])
  expect(collectionCount(ttc)).toBe(2)
  expectSameTables(collectionFace(ttc, 1), variable)
  expect(() => collectionFace(ttc, 2)).toThrow()
})
