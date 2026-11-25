// SPDX-License-Identifier: Apache-2.0
/**
 * A face as PowerPoint embeds it (docs/spec/font-embedding.md, 5): an uncompressed EOT
 * container, version 0x00020001, no MicroType Express and no XOR, its header filled from the
 * face's OS/2, head and name tables (the EOT submission, https://www.w3.org/submissions/EOT/,
 * section 3). The reader is pptx-artboard's `decodeEmbeddedFont`.
 */

import { nameString, table } from '@gladoffice/fonts/sfnt'

const VERSION = 0x00020001
const MAGIC = 0x504c
/** DEFAULT_CHARSET: the face's own cmap decides */
const DEFAULT_CHARSET = 1

/** The face (a single-face TrueType or OpenType file) in an EOT container. */
export function eotOf(face: Uint8Array): Uint8Array<ArrayBuffer> {
  const view = new DataView(face.buffer, face.byteOffset, face.byteLength)
  const os2 = table(face, 0, 'OS/2')
  const head = table(face, 0, 'head')
  const strings = [1, 2, 5, 4].map((id) => nameString(face, id))
  const header = 80 + strings.reduce((sum, s) => sum + 4 + s.length * 2, 0) + 4
  const out = new Uint8Array(header + face.length)
  const eot = new DataView(out.buffer)
  eot.setUint32(0, out.length, true)
  eot.setUint32(4, face.length, true)
  eot.setUint32(8, VERSION, true)
  eot.setUint32(12, 0, true)
  if (os2 && os2.length >= 78) {
    out.set(face.subarray(os2.at + 32, os2.at + 42), 16)
    eot.setUint8(27, view.getUint16(os2.at + 62) & 1)
    eot.setUint32(28, view.getUint16(os2.at + 4), true)
    eot.setUint16(32, view.getUint16(os2.at + 8), true)
    for (let i = 0; i < 4; i++) eot.setUint32(36 + i * 4, view.getUint32(os2.at + 42 + i * 4), true)
    // the code page ranges came with OS/2 version 1
    if (os2.length >= 86)
      for (let i = 0; i < 2; i++)
        eot.setUint32(52 + i * 4, view.getUint32(os2.at + 78 + i * 4), true)
  } else eot.setUint32(28, 400, true)
  eot.setUint8(26, DEFAULT_CHARSET)
  eot.setUint16(34, MAGIC, true)
  if (head && head.length >= 12) eot.setUint32(60, view.getUint32(head.at + 8), true)
  // 64 to 80: four reserved words, zero
  let at = 80
  // the family, style, version and full names, then an empty root string: each after its
  // padding word and its byte count
  for (const text of [...strings, '']) {
    at += 2
    eot.setUint16(at, text.length * 2, true)
    at += 2
    for (let i = 0; i < text.length; i++, at += 2) eot.setUint16(at, text.charCodeAt(i), true)
  }
  out.set(face, at)
  return out
}
