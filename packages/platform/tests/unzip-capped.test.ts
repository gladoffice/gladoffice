// SPDX-License-Identifier: Apache-2.0
// A small zip (a dotLottie, a HyperFrames composition) read whole with caps on what its
// entries declare (security review 2026-11-13).
import { deflateSync, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { inflateWithin, readZipPayload, unzipCapped } from '../src/unzip-capped'

const CAPS = { entry: 4 << 20, total: 4 << 20, count: 8 }

/** Bytes fflate produced while inflating, the work an under-declared entry costs. */
const work = vi.hoisted(() => ({ bytes: 0 }))
vi.mock('fflate', async (actual) => {
  const fflate = await actual<typeof import('fflate')>()
  class Inflate extends fflate.Inflate {
    constructor(handler: (chunk: Uint8Array, final: boolean) => void) {
      super((chunk, final) => {
        work.bytes += chunk.length
        handler(chunk, final)
      })
    }
  }
  return {
    ...fflate,
    Inflate,
    // inflateSync runs the whole stream whatever buffer it is given
    inflateSync: (data: Uint8Array, options?: { out?: Uint8Array }) => {
      work.bytes += fflate.inflateSync(data).length
      return fflate.inflateSync(data, options)
    },
  }
})

/** `zip` (no comment, no extra fields) as a writer that always emits ZIP64 lays it out. */
function toZip64(zip: Uint8Array, offsetToo = true): Uint8Array {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const eocd = zip.length - 22
  const count = view.getUint16(eocd + 10, true)
  const offset = view.getUint32(eocd + 16, true)
  const parts: Uint8Array[] = [zip.subarray(0, offset)]
  let size = 0
  // APPNOTE order: uncompressed size, compressed size, then (when moved) the local offset
  const moved = offsetToo ? [24, 20, 42] : [24, 20]
  for (let at = offset, i = 0; i < count; i++) {
    const name = view.getUint16(at + 28, true)
    const record = new Uint8Array(46 + name + 4 + 8 * moved.length)
    record.set(zip.subarray(at, at + 46 + name))
    const out = new DataView(record.buffer)
    out.setUint16(30, 4 + 8 * moved.length, true)
    out.setUint16(46 + name, 1, true)
    out.setUint16(48 + name, 8 * moved.length, true)
    moved.forEach((field, index) => {
      out.setUint32(50 + name + 8 * index, view.getUint32(at + field, true), true)
      out.setUint32(field, 0xffffffff, true)
    })
    parts.push(record)
    size += record.length
    at += 46 + name
  }
  const tail = new Uint8Array(56 + 20 + 22)
  const end = new DataView(tail.buffer)
  end.setUint32(0, 0x06064b50, true)
  end.setUint32(4, 44, true)
  end.setUint32(24, count, true)
  end.setUint32(32, count, true)
  end.setUint32(40, size, true)
  end.setUint32(48, offset, true)
  end.setUint32(56, 0x07064b50, true)
  end.setUint32(64, offset + size, true)
  end.setUint32(72, 1, true)
  end.setUint32(76, 0x06054b50, true)
  for (const field of [84, 86]) end.setUint16(field, 0xffff, true)
  for (const field of [88, 92]) end.setUint32(field, 0xffffffff, true)
  parts.push(tail)
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  parts.reduce((at, part) => (out.set(part, at), at + part.length), 0)
  return out
}

test('a small zip written as ZIP64 opens within the same caps', () => {
  const zip = toZip64(zipSync({ 'a.json': strToU8('{"a":1}'), 'b.txt': strToU8('hello') }))
  const files = unzipCapped(zip, { entry: 1024, total: 4096, count: 8 })
  expect(new TextDecoder().decode(files['b.txt'])).toBe('hello')
  expect(() => unzipCapped(zip, { entry: 1024, total: 4096, count: 1 })).toThrow(/zip rejected/)
})

test('a ZIP64 entry that moves only its sizes opens, and as fflate reads it', () => {
  // the layout of Go's archive/zip testdata zip64.zip: sizes in the ZIP64 field, the local
  // header offset an ordinary 32-bit value
  const zip = toZip64(zipSync({ README: strToU8('This small file is in ZIP64 format.\n') }), false)
  const files = unzipCapped(zip, { entry: 1024, total: 4096, count: 8 })
  expect(files).toEqual(unzipSync(zip))
  expect(new TextDecoder().decode(files.README)).toBe('This small file is in ZIP64 format.\n')
})

test('a directory with records past its count, or another count on this disk, is refused', () => {
  // a backup whose end record counts only its settings would restore no documents
  const zip = zipSync({ 'settings.json': strToU8('{}'), 'documents/a.txt': strToU8('a') })
  const total = zip.slice()
  new DataView(total.buffer).setUint16(total.length - 12, 1, true)
  expect(() => unzipCapped(total, { entry: 1024, total: 4096, count: 8 })).toThrow(/zip/)
  const both = total.slice()
  new DataView(both.buffer).setUint16(both.length - 14, 1, true)
  expect(() => unzipCapped(both, { entry: 1024, total: 4096, count: 8 })).toThrow(/zip/)
})

test('an entry that declares too little stops inflating just past its claim', () => {
  const bomb = declaring(zipSync({ 'bomb.bin': new Uint8Array(32 << 20) }), 10)
  work.bytes = 0
  expect(() => unzipCapped(bomb, { entry: 1024, total: 4096, count: 8 })).toThrow(/zip rejected/)
  expect(work.bytes).toBeLessThan(8 << 20)
})

/** A one-entry deflated zip whose compressed extent is `data`, declaring `size`. */
function oneDeflated(data: Uint8Array, size: number): Uint8Array {
  const name = strToU8('a.bin')
  const out = new Uint8Array(30 + name.length + data.length + 46 + name.length + 22)
  const view = new DataView(out.buffer)
  const header = (at: number, signature: number, central: boolean) => {
    view.setUint32(at, signature, true)
    const shift = central ? 2 : 0
    view.setUint16(at + 8 + shift, 8, true)
    view.setUint32(at + 18 + shift, data.length, true)
    view.setUint32(at + 22 + shift, size, true)
    view.setUint16(at + 26 + shift, name.length, true)
    out.set(name, at + (central ? 46 : 30))
  }
  header(0, 0x04034b50, false)
  out.set(data, 30 + name.length)
  const central = 30 + name.length + data.length
  header(central, 0x02014b50, true)
  const end = central + 46 + name.length
  view.setUint32(end, 0x06054b50, true)
  view.setUint16(end + 8, 1, true)
  view.setUint16(end + 10, 1, true)
  view.setUint32(end + 12, 46 + name.length, true)
  view.setUint32(end + 16, central, true)
  return out
}

test('a DEFLATE stream that ends before its compressed extent is refused, and not read on', () => {
  const content = strToU8('hello hello hello')
  const stream = deflateSync(content)
  expect(unzipCapped(oneDeflated(stream, content.length), CAPS)['a.bin']).toEqual(content)
  // 1 MiB left after the end of the stream: refused, without feeding the tail on
  const tail = new Uint8Array(stream.length + (1 << 20))
  tail.set(stream)
  expect(() => unzipCapped(oneDeflated(tail, content.length), CAPS)).toThrow(/after its end/)
  // one byte left
  const one = new Uint8Array(stream.length + 1)
  one.set(stream)
  expect(() => unzipCapped(oneDeflated(one, content.length), CAPS)).toThrow(/after its end/)
})

test('the entry count is capped from the end record before any name is read', () => {
  const end = new Uint8Array(22)
  const view = new DataView(end.buffer)
  view.setUint32(0, 0x06054b50, true)
  view.setUint16(8, 50000, true)
  view.setUint16(10, 50000, true)
  expect(() => unzipCapped(end, { entry: 1024, total: 4096, count: 8 })).toThrow(
    /50000 parts exceeds/,
  )
})

/** `zip` with every entry's declared size set to `size` (both headers) */
function declaring(zip: Uint8Array, size: number): Uint8Array {
  const copy = zip.slice()
  const view = new DataView(copy.buffer)
  for (let at = 0; at + 4 <= copy.length; at++) {
    if (view.getUint32(at, true) === 0x04034b50) view.setUint32(at + 22, size, true)
    if (view.getUint32(at, true) === 0x02014b50) view.setUint32(at + 24, size, true)
  }
  return copy
}

test('a stored entry is capped by the bytes it copies, not only the size it declares', () => {
  // fflate copies a stored entry's compressed length whatever it declares uncompressed
  const zip = zipSync({ 'big.bin': new Uint8Array(64 * 1024) }, { level: 0 })
  expect(() => unzipCapped(declaring(zip, 1), { entry: 1024, total: 4096, count: 8 })).toThrow(
    /zip rejected/,
  )
})

test('every entry is checked against the caps before any entry is expanded', () => {
  const zip = zipSync({ 'a.bin': new Uint8Array(4000).fill(1), 'b.bin': new Uint8Array(10) })
  const copy = zip.slice()
  const view = new DataView(copy.buffer)
  // the first entry's data is broken, the last one declares past the total
  let local = 0
  let central = 0
  for (let at = 0; at + 4 <= copy.length; at++) {
    if (view.getUint32(at, true) === 0x04034b50 && local++ === 0)
      copy.fill(
        0xff,
        at + 30 + view.getUint16(at + 26, true),
        at + 34 + view.getUint16(at + 26, true),
      )
    if (view.getUint32(at, true) === 0x02014b50 && central++ === 1)
      view.setUint32(at + 24, 1 << 20, true)
  }
  expect(() => unzipCapped(copy, { entry: 1 << 21, total: 1 << 19, count: 8 })).toThrow(
    /zip rejected/,
  )
})

test('an entry that inflates to more or fewer bytes than it declares is refused, never cut', () => {
  const zip = zipSync({ 'part.bin': new Uint8Array(1000).fill(7) })
  for (const size of [100, 1001])
    expect(() => unzipCapped(declaring(zip, size), { entry: 4096, total: 4096, count: 8 })).toThrow(
      /zip rejected/,
    )
  expect(unzipCapped(zip, { entry: 4096, total: 4096, count: 8 })['part.bin']).toHaveLength(1000)
})

test('a stored entry the caller picks is a view into the zip, not a copy', () => {
  const sound = new Uint8Array(4096).map((_, i) => i & 0xff)
  const zip = zipSync({
    'a.json': [strToU8('{"a":1}'), { level: 6 }],
    'media/s.wav': [sound, { level: 0 }],
  })
  const files = unzipCapped(zip, { entry: 1 << 20, total: 1 << 20, count: 8 }, undefined, (name) =>
    name.startsWith('media/'),
  )
  expect(files['media/s.wav']!.buffer).toBe(zip.buffer)
  expect(Buffer.compare(files['media/s.wav']!, sound)).toBe(0)
  expect(files['a.json']!.buffer).not.toBe(zip.buffer)
  expect(new TextDecoder().decode(files['a.json'])).toBe('{"a":1}')
})

test('a small zip is read whole only within what its entries may declare', () => {
  const zip = zipSync({ 'a.json': strToU8('{"a":1}'), 'b/c.txt': strToU8('hello') })
  const files = unzipCapped(zip, { entry: 1024, total: 4096, count: 8 })
  expect(new TextDecoder().decode(files['b/c.txt'])).toBe('hello')
  // fflate allocates what an entry declares: 1 GB from a 200-byte file
  expect(() =>
    unzipCapped(declaring(zip, 1 << 30), { entry: 1024, total: 4096, count: 8 }),
  ).toThrow(/zip rejected/)
  // the total and the count
  const many = zipSync(
    Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [`${i}.txt`, strToU8('x'.repeat(400))]),
    ),
  )
  expect(() => unzipCapped(many, { entry: 1024, total: 4096, count: 100 })).toThrow(/zip rejected/)
  expect(() => unzipCapped(many, { entry: 1024, total: 1 << 20, count: 8 })).toThrow(/zip rejected/)
})

test('a deflated entry with no stream that declares 0 bytes is empty; one that declares bytes, or inflates past 0, is refused', () => {
  // Word writes an empty part as a DEFLATE entry with no data at all (zip-gate reads it alike)
  expect(inflateWithin(new Uint8Array(), 0, 'empty')).toEqual(new Uint8Array())
  expect(inflateWithin(new Uint8Array([0x03, 0x00]), 0, 'empty')).toEqual(new Uint8Array())
  expect(() => inflateWithin(new Uint8Array(), 5, 'empty')).toThrow(/does not inflate/)
  expect(() => inflateWithin(deflateSync(strToU8('abc')), 0, 'grows')).toThrow(
    /inflates past its declared size/,
  )
  const entry = { name: 'word/empty.xml', method: 8, csize: 0, usize: 0, dataStart: 0 }
  const read = () => new Uint8Array()
  expect(readZipPayload(read, entry)).toBe(0)
  expect(() => readZipPayload(read, { ...entry, usize: 5 })).toThrow(/empty DEFLATE stream/)
  const grows = deflateSync(strToU8('abc'))
  expect(() =>
    readZipPayload((at, length) => grows.subarray(at, at + length), {
      ...entry,
      csize: grows.length,
    }),
  ).toThrow()
})

test('an entry named __proto__ is kept as an entry, and its U+FEFF twin refused', () => {
  // fflate cannot zip an entry named __proto__: zip a same-length stand-in and rename it in
  // the bytes (local and central headers; a name is not part of the CRC)
  const named = (files: Record<string, Uint8Array>) => {
    const zip = zipSync(files)
    const [from, to] = [strToU8('__proto_X'), strToU8('__proto__')]
    for (let at = 0; at + from.length <= zip.length; at++)
      if (from.every((byte, i) => zip[at + i] === byte)) zip.set(to, at)
    return zip
  }
  const alone = unzipCapped(named({ __proto_X: strToU8('p'), a: strToU8('a') }), CAPS)
  expect(Object.keys(alone).sort()).toEqual(['__proto__', 'a'])
  const marked = `${String.fromCharCode(0xfeff)}__proto_X`
  const zip = named({ __proto_X: strToU8('p'), [marked]: strToU8('q') })
  expect(() => unzipCapped(zip, CAPS)).toThrow(/two entries decode to the same name: __proto__/)
})

test('two entries whose names decode alike (a leading U+FEFF dropped) are refused, never one kept', () => {
  const marked = `${String.fromCharCode(0xfeff)}document.json`
  const zip = zipSync({ 'document.json': strToU8('{"a":1}'), [marked]: strToU8('{"b":2}') })
  expect(() => unzipCapped(zip, CAPS)).toThrow(
    /two entries decode to the same name: document\.json/,
  )
})

test('reserves skipped entries without inflating them', () => {
  const zip = zipSync({ 'cover.bin': strToU8('cover'), 'book.fb2': strToU8('book') })
  const select = (name: string) => name === 'book.fb2'
  const caps = { entry: 8, count: 2, total: 9 }
  work.bytes = 0
  expect(unzipCapped(zip, caps, select)).toEqual({ 'book.fb2': strToU8('book') })
  expect(work.bytes).toBe(4)
  expect(() => unzipCapped(zip, { ...caps, total: 8 }, select)).toThrow(/limit/)
})

test('select keeps only the entries it picks, a directory entry too', () => {
  const zip = zipSync({ 'books/': new Uint8Array(0), 'books/story.fb2': strToU8('book') })
  expect(unzipCapped(zip, CAPS, (name) => name.endsWith('.fb2'))).toEqual({
    'books/story.fb2': strToU8('book'),
  })
  expect(Object.keys(unzipCapped(zip, CAPS))).toEqual(['books/', 'books/story.fb2'])
})

test('refuses a DEFLATE block with an invalid length complement', () => {
  const data = strToU8('example')
  const block = deflateSync(data, { level: 0 })
  expect(unzipCapped(oneDeflated(block, data.length), CAPS)['a.bin']).toEqual(data)
  block[3] = block[3]! ^ 1
  expect(() => unzipCapped(oneDeflated(block, data.length), CAPS)).toThrow(/cannot be inflated/)
})
