// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { decodeText, encodeText, isTextFile } from '../src/text'

const bytes = (...values: number[]) => new Uint8Array(values)

describe('text files', () => {
  it('reads UTF-8 with and without a BOM and writes them back identically', () => {
    const plain = new TextEncoder().encode('héllo\nworld')
    const decoded = decodeText(plain)
    expect(decoded).toEqual({ text: 'héllo\nworld', encoding: 'utf-8', bom: false })
    expect(encodeText(decoded!.text, decoded!.encoding, decoded!.bom)).toEqual(plain)

    const withBom = bytes(0xef, 0xbb, 0xbf, ...new TextEncoder().encode('x'))
    expect(decodeText(withBom)).toEqual({ text: 'x', encoding: 'utf-8', bom: true })
    expect(encodeText('x', 'utf-8', true)).toEqual(withBom)
  })

  it('reads and writes UTF-16 with a BOM in both byte orders', () => {
    const le = bytes(0xff, 0xfe, 0x41, 0x00, 0x42, 0x00)
    const be = bytes(0xfe, 0xff, 0x00, 0x41, 0x00, 0x42)
    expect(decodeText(le)).toEqual({ text: 'AB', encoding: 'utf-16le', bom: true })
    expect(decodeText(be)).toEqual({ text: 'AB', encoding: 'utf-16be', bom: true })
    expect(encodeText('AB', 'utf-16le', true)).toEqual(le)
    expect(encodeText('AB', 'utf-16be', true)).toEqual(be)
  })

  it('refuses binary data and text in other encodings', () => {
    expect(decodeText(bytes(0x50, 0x4b, 0x03, 0x04, 0x00, 0x00))).toBeNull()
    expect(decodeText(bytes(0x63, 0x61, 0x66, 0xe9))).toBeNull()
    expect(isTextFile(bytes(0x00, 0x01, 0x02))).toBe(false)
    expect(isTextFile(new TextEncoder().encode('# notes'))).toBe(true)
    expect(isTextFile(new Uint8Array())).toBe(true)
  })

  it('a NUL after the first 8 KB still makes the file binary', () => {
    const data = new Uint8Array(9000).fill(0x61)
    data[8500] = 0
    expect(isTextFile(data)).toBe(false)
  })
})
