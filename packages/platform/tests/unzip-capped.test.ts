// SPDX-License-Identifier: Apache-2.0
// A small zip (a dotLottie, a HyperFrames composition) read whole with caps on what its
// entries declare (security review 2026-11-13).
import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { inflateWithin, unzipCapped } from '../src/unzip-capped'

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

test('a stored entry the caller picks is a view into the zip, not a copy', () => {
  const sound = new Uint8Array(4096).map((_, i) => i & 0xff)
  const zip = zipSync({
    'a.json': [strToU8('{"a":1}'), { level: 6 }],
    'media/s.wav': [sound, { level: 0 }],
  })
  const files = unzipCapped(zip, { entry: 1 << 20, total: 1 << 20, count: 8 }, (name) =>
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

test('a deflated entry with no stream at all is refused; an empty stream (03 00) is read', () => {
  expect(() => inflateWithin(new Uint8Array(), 0, 'empty')).toThrow(/does not inflate/)
  expect(inflateWithin(new Uint8Array([0x03, 0x00]), 0, 'empty')).toEqual(new Uint8Array())
})
