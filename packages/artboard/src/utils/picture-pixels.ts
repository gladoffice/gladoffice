// SPDX-License-Identifier: Apache-2.0

/** a picture's pixels at the size asked for */
export interface PicturePixels {
  w: number
  h: number
  data: Uint8ClampedArray
}

/** a w × h picture's size with its long side at most `side`, never larger than it is */
export function within(side: number, w: number, h: number): { w: number; h: number } {
  const s = Math.min(1, side / Math.max(w, h))
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }
}

/** the picture at `src`, drawn at the size `fit` gives for its own */
export async function picturePixels(
  src: string,
  fit: (w: number, h: number) => { w: number; h: number },
): Promise<PicturePixels> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = src
  await img.decode()
  const { w, h } = fit(img.naturalWidth, img.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('No 2D canvas')
  ctx.drawImage(img, 0, 0, w, h)
  return { w, h, data: ctx.getImageData(0, 0, w, h).data }
}
