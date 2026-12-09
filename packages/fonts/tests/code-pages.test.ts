// SPDX-License-Identifier: Apache-2.0
// docs/spec/font-embedding.md, section 5 (Setting a bit): OS/2 ulCodePageRange1 of a face.
import { describe, expect, it } from 'vitest'
import { codePageRange1, sfntChecksum, withCodePageBit } from '../src/sfnt'
import { repoFont } from './helpers'

const CARLITO = repoFont('Carlito-Regular.ttf')

/** every table's directory checksum, and the whole file's sum against head's magic */
function checksumsValid(bytes: Uint8Array): boolean {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < v.getUint16(4); i++) {
    const entry = 12 + i * 16
    const tag = String.fromCharCode(...bytes.subarray(entry, entry + 4))
    const at = v.getUint32(entry + 8)
    const table = bytes.slice(at, at + v.getUint32(entry + 12))
    // head's own checksum is taken with checkSumAdjustment zero
    if (tag === 'head') new DataView(table.buffer).setUint32(8, 0)
    if (sfntChecksum(table) !== v.getUint32(entry + 4)) return false
  }
  return sfntChecksum(bytes) === 0xb1b0afba
}

describe('code page bits of a face', () => {
  it('a set code page bit leaves the face with valid table and file checksums', () => {
    expect(checksumsValid(CARLITO)).toBe(true)
    const before = codePageRange1(CARLITO)!
    expect(before & (1 << 18)).toBe(0)
    const out = withCodePageBit(CARLITO, 18)
    expect(out).not.toBe(CARLITO)
    expect(codePageRange1(out)).toBe((before | (1 << 18)) >>> 0)
    expect(checksumsValid(out)).toBe(true)
    expect(out.length).toBe(CARLITO.length)
    // the source is left as it was, a Node Buffer too (its slice shares the memory)
    expect(codePageRange1(CARLITO)).toBe(before)
    const buffer = Buffer.from(CARLITO)
    expect(codePageRange1(withCodePageBit(buffer, 18))).toBe((before | (1 << 18)) >>> 0)
    expect(codePageRange1(buffer)).toBe(before)
  })

  it('a bit the face declares, or a face without the field, is returned as it was', () => {
    const once = withCodePageBit(CARLITO, 20)
    expect(withCodePageBit(once, 20)).toBe(once)
    const tiny = new Uint8Array(8)
    expect(withCodePageBit(tiny, 18)).toBe(tiny)
    expect(codePageRange1(tiny)).toBeUndefined()
  })
})
