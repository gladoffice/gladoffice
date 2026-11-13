// SPDX-License-Identifier: Apache-2.0
// A MOBI's font records are inflated with a cap (security review 2026-11-13).
import { deflateSync } from 'node:zlib'
import { expect, test } from 'vitest'
import { FONT_LIMIT, unzlibCapped } from '../src/unzlib'

test('a MOBI font record inflates to at most 32 MB, a real font in full', () => {
  const font = new Uint8Array(100_000).map((_, i) => (i * 31) & 255)
  expect([...unzlibCapped(new Uint8Array(deflateSync(font)))]).toEqual([...font])
  // 64 MB of zeros (about 64 KB packed): refused, never held whole
  const bomb = new Uint8Array(deflateSync(Buffer.alloc(64 * 1024 * 1024)))
  expect(() => unzlibCapped(bomb)).toThrow(/too large/)
  expect(FONT_LIMIT).toBe(32 * 1024 * 1024)
})
