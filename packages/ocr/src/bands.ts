// SPDX-License-Identifier: Apache-2.0

// The renderer still has the pixels here. Keep only small crops so queued pages
// need neither a second PNG decode nor a full uncompressed page apiece.
export function inkBands(
  { data, width, height }: { data: Uint8ClampedArray; width: number; height: number },
  scale: number,
  resize: (src: Uint8Array, sw: number, sh: number, dw: number, dh: number) => Uint8Array,
) {
  const bands = []
  let top = 0
  for (let y = 0; y <= height; y++) {
    let ink = 0
    if (y < height) {
      for (let i = y * width * 4; i < (y + 1) * width * 4; i += 4) {
        if (data[i]! + data[i + 1]! + data[i + 2]! < 3 * 160) ink++
        if (ink >= width * 0.01) break
      }
    }
    if (ink >= width * 0.01) continue
    const h = y - top
    if (h >= 40 * scale && h > 30) {
      // Tesseract needs whitespace around an isolated line.
      const w = Math.max(1, Math.round((width * 30) / h))
      const src = new Uint8Array(data.buffer, data.byteOffset + top * width * 4, h * width * 4)
      const rgba = new Uint8Array(w * 40 * 4).fill(255)
      rgba.set(resize(src, width, h, w, 30), 5 * w * 4)
      const sy = h / 30
      bands.push({ top, bottom: y, start: top - 5 * sy, sy, width: w, height: 40, rgba })
    }
    top = y + 1
  }
  return bands
}
