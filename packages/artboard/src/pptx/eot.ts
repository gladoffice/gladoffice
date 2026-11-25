// SPDX-License-Identifier: Apache-2.0
/**
 * A face as PowerPoint embeds it (docs/spec/font-embedding.md, 5): an uncompressed EOT
 * container, version 0x00020001, no MicroType Express and no XOR, its header filled from the
 * face's OS/2, head and name tables (the EOT submission, https://www.w3.org/submissions/EOT/,
 * section 3). The reader is pptx-artboard's `decodeEmbeddedFont`.
 */

const VERSION = 0x00020001
const MAGIC = 0x504c
/** DEFAULT_CHARSET: the face's own cmap decides */
const DEFAULT_CHARSET = 1

/** a table of a single-face sfnt: where it starts and how long it is, or null */
function table(view: DataView, tag: string): { at: number; length: number } | null {
  if (view.byteLength < 12) return null
  const count = view.getUint16(4)
  for (let i = 0; i < count; i++) {
    const entry = 12 + i * 16
    if (entry + 16 > view.byteLength) return null
    let name = ''
    for (let j = 0; j < 4; j++) name += String.fromCharCode(view.getUint8(entry + j))
    if (name !== tag) continue
    const at = view.getUint32(entry + 8)
    const length = view.getUint32(entry + 12)
    return at + length <= view.byteLength ? { at, length } : null
  }
  return null
}

/** name `id` of the face, Windows English first, then any Windows or Unicode name, then Mac */
function nameOf(view: DataView, id: number): string {
  const names = table(view, 'name')
  if (!names || names.length < 6) return ''
  const count = view.getUint16(names.at + 2)
  const strings = names.at + view.getUint16(names.at + 4)
  let best: { rank: number; text: string } | null = null
  for (let i = 0; i < count; i++) {
    const record = names.at + 6 + i * 12
    if (record + 12 > names.at + names.length || view.getUint16(record + 6) !== id) continue
    const platform = view.getUint16(record)
    const language = view.getUint16(record + 4)
    const length = view.getUint16(record + 8)
    const at = strings + view.getUint16(record + 10)
    if (at + length > view.byteLength) continue
    const rank =
      platform === 3 && language === 0x409 ? 0 : platform === 3 ? 1 : platform === 0 ? 2 : 3
    if (best && best.rank <= rank) continue
    let text = ''
    if (platform === 1)
      for (let j = 0; j < length; j++) text += String.fromCharCode(view.getUint8(at + j))
    else for (let j = 0; j + 1 < length; j += 2) text += String.fromCharCode(view.getUint16(at + j))
    best = { rank, text }
  }
  return best?.text ?? ''
}

/** The face (a single-face TrueType or OpenType file) in an EOT container. */
export function eotOf(face: Uint8Array): Uint8Array<ArrayBuffer> {
  const view = new DataView(face.buffer, face.byteOffset, face.byteLength)
  const os2 = table(view, 'OS/2')
  const head = table(view, 'head')
  const strings = [1, 2, 5, 4].map((id) => nameOf(view, id))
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
