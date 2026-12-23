// SPDX-License-Identifier: Apache-2.0
/**
 * sfnt to WOFF2 (docs/spec/viewers.md, Font › Save As), loaded only on Save As WOFF2: the
 * tables untransformed (the null transform, which the format allows for `glyf` and
 * `loca` too) in one stream compressed with our own Brotli compressor.
 */
import { inSlices } from '@gladoffice/platform/slices'
import { brotliCompress } from './brotli'
import { tables as tablesOf } from './sfnt'

/** the WOFF2 table tags with a one-byte code (WOFF2 specification, 5.1) */
const KNOWN =
  'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'
    .match(/.{4}\s?/g)!
    .map((tag) => tag.slice(0, 4))

function base128(value: number): number[] {
  const out = [value & 0x7f]
  value = Math.floor(value / 128)
  while (value > 0) {
    out.unshift((value & 0x7f) | 0x80)
    value = Math.floor(value / 128)
  }
  return out
}

export async function sfntToWoff2(
  sfnt: Uint8Array,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const flavor = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength).getUint32(0)
  const tables = tablesOf(sfnt)
  const tags = [...tables.keys()].sort()
  const directory: number[] = []
  let streamLength = 0
  let sfntSize = 12 + 16 * tags.length
  for (const tag of tags) {
    const length = tables.get(tag)!.length
    const known = KNOWN.indexOf(tag)
    // transform version 3 is the null transform for glyf and loca; 0 is for the others
    const nullTransform = tag === 'glyf' || tag === 'loca' ? 0xc0 : 0
    directory.push((known < 0 ? 63 : known) | nullTransform)
    if (known < 0) for (let i = 0; i < 4; i++) directory.push(tag.charCodeAt(i))
    directory.push(...base128(length))
    streamLength += length
    sfntSize += (length + 3) & ~3
  }
  const stream = new Uint8Array(streamLength)
  let at = 0
  for (const tag of tags) {
    stream.set(tables.get(tag)!, at)
    at += tables.get(tag)!.length
  }
  const compressed = await inSlices(brotliCompress(stream, onProgress))
  const length = (48 + directory.length + compressed.length + 3) & ~3
  const out = new Uint8Array(length)
  const view = new DataView(out.buffer)
  out.set([0x77, 0x4f, 0x46, 0x32]) // wOF2
  view.setUint32(4, flavor)
  view.setUint32(8, length)
  view.setUint16(12, tags.length)
  view.setUint32(16, sfntSize)
  view.setUint32(20, compressed.length)
  view.setUint16(24, 1) // version 1.0
  out.set(directory, 48)
  out.set(compressed, 48 + directory.length)
  return out
}
