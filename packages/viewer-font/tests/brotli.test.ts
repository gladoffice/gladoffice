// SPDX-License-Identifier: Apache-2.0
// Our Brotli compressor (Save As WOFF2) against Node's own Brotli decoder.
import { randomBytes } from 'node:crypto'
import { brotliDecompressSync } from 'node:zlib'
import { atOnce } from '@gladoffice/platform/slices'
import { expect, test } from 'vitest'
import { brotliCompress, huffmanLengths } from '../src/brotli'

const roundTrip = (input: Uint8Array) => {
  const packed = atOnce(brotliCompress(input))
  expect(Buffer.compare(brotliDecompressSync(packed), Buffer.from(input))).toBe(0)
  return packed
}

test('Brotli streams decode back to their input', () => {
  roundTrip(new Uint8Array(0))
  roundTrip(Uint8Array.of(7))
  roundTrip(new TextEncoder().encode('abcabcabcabcabcabc'))
  roundTrip(new Uint8Array(5000).fill(65))
  roundTrip(new Uint8Array(randomBytes(70_000)))
  let text = ''
  for (let i = 0; i < 20_000; i++) text += `line ${i % 97} of the text, ${(i * 31) % 1000}\n`
  const bytes = new TextEncoder().encode(text)
  const packed = roundTrip(bytes)
  expect(packed.length).toBeLessThan(bytes.length / 4)
  // more than one meta-block
  const big = new Uint8Array(5_000_000)
  for (let i = 0; i < big.length; i++) big[i] = (i * 7 + (i >> 10)) & 0xff
  roundTrip(big)
})

test('the compressor pauses often, with progress on the way', () => {
  const done: number[] = []
  const steps = [...brotliCompress(new Uint8Array(randomBytes(1_000_000)), (at) => done.push(at))]
  expect(steps.length).toBeGreaterThan(500)
  expect(done.length).toBeGreaterThan(3)
  expect(done.at(-1)).toBe(1_000_000)
})

test('Huffman code lengths respect the limit', () => {
  const counts = Array.from({ length: 40 }, (_, i) => 2 ** Math.min(i, 30))
  const lengths = huffmanLengths(counts, 15)
  expect(Math.max(...lengths)).toBeLessThanOrEqual(15)
  expect([...lengths].reduce((sum, l) => sum + 2 ** -l, 0)).toBeCloseTo(1)
})
