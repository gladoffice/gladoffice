// SPDX-License-Identifier: Apache-2.0
/**
 * SVG → PNG bytes in the browser.
 *
 * The document is handed to an `<img>` through a Blob URL rather than a data
 * URL — WebKit refuses very long data URLs — and drawn into an offscreen canvas
 * at the requested pixel size, so the scale factor of a PNG export costs
 * nothing in the SVG itself.
 */

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('The frame could not be rasterized.'))
    image.src = url
  })
}

/** The canvas as PNG (the frame rasterizer's and the sprite sheet's encoder). */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('The frame could not be encoded as PNG.'))
    }, 'image/png')
  })
}

/** One SVG document in, PNG bytes out. */
export async function browserRasterizer(
  svgText: string,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }))
  try {
    const image = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser has no 2D canvas context.')
    context.clearRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    return new Uint8Array(await (await canvasToPng(canvas)).arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}
