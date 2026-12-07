// SPDX-License-Identifier: Apache-2.0
/**
 * No export time in an MP4 (docs/spec/video.md, 4, No export time in the MP4): Mediabunny
 * writes the clock into the creation and modification times of `mvhd`, `tkhd` and `mdhd`
 * and has no option for them, so they are set to 0, "unspecified", after muxing.
 */
const CONTAINERS = new Set(['moov', 'trak', 'mdia'])
const STAMPED = new Set(['mvhd', 'tkhd', 'mdhd'])

/** `bytes` with those times cleared, changed in place (version 0 and 1 headers). */
export function unstampMp4<T extends Uint8Array>(bytes: T): T {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const walk = (start: number, end: number) => {
    for (let at = start; at + 8 <= end;) {
      let size = view.getUint32(at)
      let header = 8
      if (size === 1) {
        if (at + 16 > end) return
        size = Number(view.getBigUint64(at + 8))
        header = 16
      } else if (size === 0) size = end - at
      if (size < header || at + size > end) return
      const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
      const body = at + header
      if (CONTAINERS.has(type)) walk(body, at + size)
      else if (STAMPED.has(type)) {
        // version, flags, then creation and modification: 32 bits each, 64 in version 1
        const times = bytes[body] === 1 ? 16 : 8
        if (body + 4 + times <= at + size) bytes.fill(0, body + 4, body + 4 + times)
      }
      at += size
    }
  }
  walk(0, bytes.length)
  return bytes
}
