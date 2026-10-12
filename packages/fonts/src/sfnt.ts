// SPDX-License-Identifier: Apache-2.0
/**
 * Just enough of the OpenType file format to pick a face and check its license: the
 * faces of a collection (`.ttc`), their PostScript names and their OS/2 `fsType`.
 */

const tag = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

/** Where each face's table directory starts: one entry for a single font. */
function faceOffsets(bytes: Uint8Array): number[] {
  if (bytes.byteLength < 12) return []
  if (tag(bytes, 0) !== 'ttcf') return [0]
  const v = view(bytes)
  return Array.from({ length: v.getUint32(8) }, (_, i) => v.getUint32(12 + i * 4))
}

/** The number of faces in a font file (a collection has several). */
export function faceCount(bytes: Uint8Array): number {
  return faceOffsets(bytes).length
}

/** A table of face `index`: its offset and length in `bytes`, or null. */
function table(
  bytes: Uint8Array,
  index: number,
  name: string,
): { at: number; length: number } | null {
  const start = faceOffsets(bytes)[index]
  if (start === undefined) return null
  const v = view(bytes)
  const count = v.getUint16(start + 4)
  for (let i = 0; i < count; i++) {
    const entry = start + 12 + i * 16
    if (tag(bytes, entry) === name)
      return { at: v.getUint32(entry + 8), length: v.getUint32(entry + 12) }
  }
  return null
}

/** The PostScript name (name ID 6) of face `index`, or '' when it has none. */
export function postscriptName(bytes: Uint8Array, index = 0): string {
  const names = table(bytes, index, 'name')
  if (!names) return ''
  const v = view(bytes)
  const count = v.getUint16(names.at + 2)
  const strings = names.at + v.getUint16(names.at + 4)
  for (let i = 0; i < count; i++) {
    const record = names.at + 6 + i * 12
    if (v.getUint16(record + 6) !== 6) continue
    const platform = v.getUint16(record)
    const length = v.getUint16(record + 8)
    const at = strings + v.getUint16(record + 10)
    // Windows and Unicode names are UTF-16BE; Macintosh Roman is ASCII for PostScript names
    if (platform === 3 || platform === 0) {
      let out = ''
      for (let j = 0; j < length; j += 2) out += String.fromCharCode(v.getUint16(at + j))
      return out
    }
    if (platform === 1) return String.fromCharCode(...bytes.subarray(at, at + length))
  }
  return ''
}

/** The face of a collection whose PostScript name is `name` (0 when none matches). */
export function faceIndexOf(bytes: Uint8Array, name: string): number {
  const count = faceCount(bytes)
  for (let i = 0; i < count; i++) if (postscriptName(bytes, i) === name) return i
  return 0
}

/**
 * Whether face `index`'s OS/2 `fsType` forbids embedding it in a document: Restricted
 * License embedding (bit 1 without the Preview & Print or Editable bits, which win when
 * an old font sets several), or Bitmap embedding only (bit 9: no outlines may be
 * embedded). A face without an OS/2 table carries no restriction.
 */
export function forbidsEmbedding(bytes: Uint8Array, index = 0): boolean {
  const os2 = table(bytes, index, 'OS/2')
  if (!os2 || os2.length < 10) return false
  const fsType = view(bytes).getUint16(os2.at + 8)
  return (fsType & 0x000e) === 0x0002 || (fsType & 0x0200) !== 0
}
