// SPDX-License-Identifier: Apache-2.0
import type { ImageElement } from '../types'
import { cropGeometry } from '../utils/crop'
import { within } from '../utils/picture-pixels'

/** the longest side sent to a provider, about that of the pictures it makes */
const SIDE = 1536

/**
 * What `el` shows of its picture as a PNG data URL: only the part inside the crop, without the
 * element's flips and filters, which stay on whatever picture it holds.
 */
export async function shownPicture(el: ImageElement): Promise<string> {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = el.src
  await image.decode()
  const { imgW, imgH, left, top } = cropGeometry(el)
  // picture pixels to a page px; a drawing has as many as wanted
  const own = el.src.startsWith('data:image/svg+xml') ? SIDE : image.naturalWidth / imgW
  const { w, h } = within(SIDE, el.width * own, el.height * own)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no 2d canvas')
  const [x, y] = [w / el.width, h / el.height]
  context.drawImage(image, left * x, top * y, imgW * x, imgH * y)
  return canvas.toDataURL('image/png')
}
