// SPDX-License-Identifier: Apache-2.0
// Limits on TIFF and WMF pictures before their decoders read them (docs/spec/quality.md).

// bytes per value of each TIFF type; the tags UTIF follows to more directories
const TYPE_SIZES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4]
const SUB_IFD_TAGS = new Set([330, 34665, 34853, 61440])

/**
 * Whether UTIF may read a TIFF's directories: at most 64 reached once each (UTIF loops
 * on a cycle), at most 1,000 tags a directory, every tag's values inside the file (UTIF
 * reads as many as a tag claims). Pixel budgets are checked per page after.
 */
export function tiffStructureOk(bytes: Uint8Array): boolean {
  const order = String.fromCharCode(bytes[0] ?? 0, bytes[1] ?? 0)
  if (order !== 'II' && order !== 'MM') return false
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const le = order === 'II'
  const u16 = (at: number) => (at + 2 <= bytes.length ? view.getUint16(at, le) : 0)
  const u32 = (at: number) => (at + 4 <= bytes.length ? view.getUint32(at, le) : 0)
  const seen = new Set<number>()
  const queue = [u32(4)]
  while (queue.length) {
    const at = queue.shift()!
    if (seen.has(at) || seen.size >= 64) return false
    seen.add(at)
    const n = u16(at)
    if (at < 8 || n > 1000 || at + 6 + n * 12 > bytes.length) return false
    for (let i = 0, e = at + 2; i < n; i++, e += 12) {
      const type = u16(e + 2)
      const count = u32(e + 4)
      const size = (TYPE_SIZES[type] ?? 0) * count
      const where = size <= 4 ? e + 8 : u32(e + 8)
      if (size > bytes.length || where + size > bytes.length) return false
      if (SUB_IFD_TAGS.has(u16(e)) && (type === 4 || type === 13))
        for (let k = 0; k < Math.min(count, 64); k++) queue.push(u32(where + k * 4))
    }
    const next = u32(at + 2 + n * 12)
    if (next) queue.push(next)
  }
  return true
}

const PLACEABLE_WMF_MAGIC = 0x9ac6cdd7
const CONVERTER_SIDE_LIMIT = 8192
const OVERSIZED_WMF_PIXEL_BUDGET = 12_000_000

/** The scale and side limits of one WMF, in place of the converter's plain cap: only whole
 *  scales keep adjacent gradient strips from acquiring antialiased seams. */
export function wmfRasterOptions(buffer: ArrayBuffer, maxSidePx: number | undefined) {
  const upTo = (dpiScale: number, side: number) => ({ dpiScale, maxWidth: side, maxHeight: side })
  const whole = (dpiScale: number) => upTo(dpiScale, CONVERTER_SIDE_LIMIT)
  if (maxSidePx === undefined || buffer.byteLength < 22) return whole(2)
  const view = new DataView(buffer)
  if (view.getUint32(0, true) !== PLACEABLE_WMF_MAGIC) return whole(2)

  const width = view.getInt16(10, true) - view.getInt16(6, true)
  const height = view.getInt16(12, true) - view.getInt16(8, true)
  const longestSide = Math.max(width, height)
  if (2 * longestSide <= CONVERTER_SIDE_LIMIT) return whole(2)
  if (longestSide <= CONVERTER_SIDE_LIMIT && width * height <= OVERSIZED_WMF_PIXEL_BUDGET)
    return whole(1)
  return upTo(1, Math.min(maxSidePx, Math.floor(Math.sqrt(OVERSIZED_WMF_PIXEL_BUDGET))))
}
