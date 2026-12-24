// SPDX-License-Identifier: Apache-2.0
// ICO out (docs/spec/image-editor.md, Full image editor → Formats): PNG pictures in an
// ICO directory. The sizes and the PNG encoding are the caller's.

/** the sizes an opened icon had, and for a picture enlarged since, up to its longer side `side` */
export function grownSizes(sizes: readonly number[], side: number): number[] {
  const [top, now] = [Math.max(...sizes), Math.min(side, 256)]
  return [...new Set([...sizes, ...[32, 48, now].filter((size) => size > top && size <= now)])]
}

/** an ICO file holding the given square PNG pictures (a 256 entry says 0 in its size bytes) */
export function encodeIco(pngs: { size: number; png: Uint8Array }[]): Uint8Array {
  const total = 6 + pngs.length * 16 + pngs.reduce((n, p) => n + p.png.length, 0)
  const out = new Uint8Array(total)
  const view = new DataView(out.buffer)
  view.setUint16(2, 1, true) // type: icon
  view.setUint16(4, pngs.length, true)
  let offset = 6 + pngs.length * 16
  pngs.forEach(({ size, png }, i) => {
    const at = 6 + i * 16
    out[at] = out[at + 1] = size >= 256 ? 0 : size
    view.setUint16(at + 4, 1, true) // colour planes
    view.setUint16(at + 6, 32, true) // bits per pixel
    view.setUint32(at + 8, png.length, true)
    view.setUint32(at + 12, offset, true)
    out.set(png, offset)
    offset += png.length
  })
  return out
}
