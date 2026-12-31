// SPDX-License-Identifier: Apache-2.0
// Blend modes on the canvas (docs/spec/image-editor.md, Off the page): a plain pixel layer is
// drawn with `globalCompositeOperation`, which has all 16 modes of the W3C formulas, instead
// of being blended a pixel at a time in JavaScript. The function names nothing outside itself,
// so tests run its very source in a real browser (tests/native-blend.test.ts).

/** a canvas holding a picture, onto which layers are drawn with their blend modes */
export interface NativeCanvas {
  /**
   * draws `src` (RGBA, `stride` pixels wide), read from (sx, sy) on, with the mode and opacity
   * (0–1), over the canvas or over `at`, [x, y, width, height] of it
   */
  draw(
    src: Uint8ClampedArray,
    stride: number,
    sx: number,
    sy: number,
    mode: string,
    opacity: number,
    at?: readonly [number, number, number, number],
  ): void
  /** the canvas's pixels, written into `out` (the picture's size) */
  read(out: Uint8ClampedArray): void
}

/** a canvas of `width` × `height` holding `data` (RGBA); null where there is no OffscreenCanvas */
export function nativeCanvas(
  width: number,
  height: number,
  data: Uint8ClampedArray,
): NativeCanvas | null {
  if (typeof OffscreenCanvas === 'undefined' || !width || !height) return null
  const options = { willReadFrequently: true }
  const ctx = new OffscreenCanvas(width, height).getContext('2d', options)
  const layer = new OffscreenCanvas(width, height)
  const layerCtx = layer.getContext('2d', options)
  if (!ctx || !layerCtx) return null
  type Bytes = Uint8ClampedArray<ArrayBuffer>
  ctx.putImageData(new ImageData(data as Bytes, width, height), 0, 0)
  return {
    draw(src, stride, sx, sy, mode, opacity, [x, y, w, h] = [0, 0, width, height]) {
      // the part of `src` under the picture, put (not blended) onto the layer's canvas
      layerCtx.putImageData(
        new ImageData(src as Bytes, stride, src.length / 4 / stride),
        x - sx,
        y - sy,
        sx,
        sy,
        w,
        h,
      )
      ctx.globalAlpha = opacity
      // colorDodge → color-dodge; Normal is source-over
      ctx.globalCompositeOperation = (
        mode === 'normal' ? 'source-over' : mode.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
      ) as GlobalCompositeOperation
      ctx.drawImage(layer, x, y, w, h, x, y, w, h)
    },
    read(out) {
      out.set(ctx.getImageData(0, 0, width, height).data)
    },
  }
}
