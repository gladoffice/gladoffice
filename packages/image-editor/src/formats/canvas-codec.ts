// SPDX-License-Identifier: Apache-2.0
// The browser's own picture codecs as the editor uses them (src/codec.ts): a picture drawn
// onto a canvas and read back, and pixels written by the canvas as PNG, JPEG or WebP. Each
// function is self-contained (it names nothing outside itself), so the command line runs
// the very same code in its local browser by its source text (packages/cli
// formats/image-browser.ts; docs/spec/image-editor.md, AI → CLI and MCP).
import type { Pixels } from '../pixels'

/** `source` drawn at `width` × `height` and read back as pixels */
export function drawnPixels(source: CanvasImageSource, width: number, height: number): Pixels {
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new RangeError(`no 2D canvas of ${width} × ${height} here`)
  // over the browser's limit Chromium and WebKit still give a context, which draws nothing;
  // up to 4096 px every engine draws, and that is what the opening falls back to
  if (Math.max(width, height) > 4096) {
    ctx.fillRect(0, 0, 1, 1)
    if (ctx.getImageData(0, 0, 1, 1).data[3] !== 255)
      throw new RangeError(`no 2D canvas of ${width} × ${height} here`)
    ctx.clearRect(0, 0, 1, 1)
  }
  ctx.drawImage(source, 0, 0, width, height)
  return { width, height, data: ctx.getImageData(0, 0, width, height).data }
}

/**
 * `p` written by the canvas as `type`; JPEG goes on white, as it has no transparency.
 * `quality` 1–100 for JPEG and WebP (92 when not given). The blob's own type says what the
 * browser really wrote (Safari writes a PNG when asked for WebP).
 */
export async function canvasEncode(
  p: Pixels,
  type: 'image/png' | 'image/jpeg' | 'image/webp',
  quality?: number,
): Promise<Blob> {
  const canvas = new OffscreenCanvas(p.width, p.height)
  const ctx = canvas.getContext('2d')!
  const image = new ImageData(new Uint8ClampedArray(p.data), p.width, p.height)
  if (type === 'image/jpeg') {
    const layer = new OffscreenCanvas(p.width, p.height)
    layer.getContext('2d')!.putImageData(image, 0, 0)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, p.width, p.height)
    ctx.drawImage(layer, 0, 0)
  } else ctx.putImageData(image, 0, 0)
  return canvas.convertToBlob({ type, quality: (quality ?? 92) / 100 })
}
