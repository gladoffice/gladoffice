// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { fromBase64, toBase64 } from '../src/base64'

describe('base64', () => {
  it('encodes like Node, across the chunk boundary', () => {
    const bytes = Uint8Array.from({ length: 0x8000 * 2 + 7 }, (_, i) => (i * 31) & 0xff)
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'))
    expect(toBase64(new Uint8Array())).toBe('')
  })

  it('decodes what it encodes', () => {
    const bytes = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7) & 0xff)
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
    expect(fromBase64('')).toEqual(new Uint8Array())
  })
})
