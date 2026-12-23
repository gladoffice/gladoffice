// SPDX-License-Identifier: Apache-2.0
// The boxes of a HEIF file (HEIC, AVIF; ISO/IEC 14496-12), for the HEIC reader and the check
// of what an AVIF holds that a save drops (losses.ts).

export interface Box {
  type: string
  /** the payload: after the header */
  start: number
  end: number
}

export function boxes(view: DataView, start: number, end: number): Box[] {
  const out: Box[] = []
  let at = start
  while (at + 8 <= end) {
    let size = view.getUint32(at)
    const type = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at + 4, 4))
    let header = 8
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    if (size < header || at + size > end) throw new Error('broken HEIF box')
    out.push({ type, start: at + header, end: at + size })
    at += size
  }
  return out
}
