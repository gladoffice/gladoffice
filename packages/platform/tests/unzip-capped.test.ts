// SPDX-License-Identifier: Apache-2.0
// A small zip (a dotLottie, a HyperFrames composition) read whole with caps on what its
// entries declare (security review 2026-11-13).
import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { unzipCapped } from '../src/unzip-capped'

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
