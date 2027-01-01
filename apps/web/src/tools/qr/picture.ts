// SPDX-License-Identifier: Apache-2.0
// Pictures of the QR code tool: a code drawn as PNG, and the pixels of a picture to read.
import { qrReader, type Picture, type QrShape, type ReadQr } from '@gladoffice/tools-core/qr'
import wasm from 'zxing-wasm/reader/zxing_reader.wasm?url'

/** px across that a saved code has at least, enough for print */
const PNG_SIZE = 1024
/** px of the longer side that is read: more only costs time, and iOS has no larger canvas */
const READ_SIZE = 4096

function canvasOf(width: number, height: number, options?: CanvasRenderingContext2DSettings) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', options)!
  // a picture without a ground of its own is read on white, as it is seen
  context.fillStyle = 'white'
  context.fillRect(0, 0, width, height)
  return { canvas, context }
}

export function pngOf({ size, path }: QrShape): Promise<Blob> {
  const scale = Math.ceil(PNG_SIZE / size)
  const { canvas, context } = canvasOf(size * scale, size * scale)
  context.fillStyle = 'black'
  context.scale(scale, scale)
  context.fill(new Path2D(path))
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no PNG'))), 'image/png'),
  )
}

export function pixelsOf(source: CanvasImageSource, width: number, height: number): Picture {
  const scale = Math.min(1, READ_SIZE / Math.max(width, height))
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
  const { canvas, context } = canvasOf(w, h, { willReadFrequently: true })
  context.drawImage(source, 0, 0, w, h)
  const pixels = context.getImageData(0, 0, w, h)
  // iOS keeps the memory of a canvas that is only let go
  canvas.width = canvas.height = 0
  return pixels
}

/** the pixels of a picture file; rejects when the browser cannot open it */
export async function pictureOf(file: Blob): Promise<Picture> {
  const url = URL.createObjectURL(file)
  try {
    // an <img>, as it opens SVG too, which createImageBitmap does not
    const image = new Image()
    image.src = url
    await image.decode()
    return pixelsOf(image, image.naturalWidth, image.naturalHeight)
  } finally {
    URL.revokeObjectURL(url)
  }
}

let reader: Promise<ReadQr> | undefined
/** loads on first use; a failed load is tried again at the next call */
export const loadReader = (): Promise<ReadQr> =>
  (reader ??= qrReader(wasm).catch((error: unknown) => {
    reader = undefined
    throw error
  }))
