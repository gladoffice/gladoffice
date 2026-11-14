// SPDX-License-Identifier: Apache-2.0
/**
 * Rendering a picture of a scene (docs/spec/scene3d.md, Rendering a picture): one draw on a
 * stage of its own (`./stage`), read with `toBlob` or `convertToBlob` in the same task as
 * the draw. The document is left as it was.
 */
import { PICTURE_TYPES, RenderError, checkRenderOptions, type RenderOptions } from './options'
import { openStage, type RenderSource } from './stage'

export { isHelper, type RenderSource } from './stage'

export interface Picture {
  bytes: Uint8Array
  mimeType: string
  extension: string
  width: number
  height: number
}

function encode(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  type: string,
  quality: number,
): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type, quality })
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new RenderError('webgl', 'Encoding failed'))),
      type,
      quality,
    ),
  )
}

/**
 * Draws `source` into a picture of `options.width` × `options.height`. Rejects with a
 * RenderError: `'size'` (with the device's `limit`), `'transparent-jpeg'`, `'format'`,
 * `'samples'` or `'webgl'`.
 */
export async function renderPicture(
  source: RenderSource,
  options: RenderOptions,
): Promise<Picture> {
  const opts = checkRenderOptions(options)
  const { width, height, format } = opts
  const stage = openStage({
    width,
    height,
    samples: opts.samples,
    transparent: opts.background === 'transparent',
    ground: opts.ground,
  })
  try {
    const restore = stage.draw(source)
    let blob: Promise<Blob>
    try {
      // the snapshot is taken now, in the same task as the draw (no preserveDrawingBuffer)
      blob = encode(stage.canvas, PICTURE_TYPES[format].mimeType, 0.92)
    } finally {
      restore()
    }
    const picture = await blob
    if (picture.type !== PICTURE_TYPES[format].mimeType)
      throw new RenderError('format', `This browser cannot write ${format.toUpperCase()}`)
    return {
      bytes: new Uint8Array(await picture.arrayBuffer()),
      mimeType: PICTURE_TYPES[format].mimeType,
      extension: PICTURE_TYPES[format].extension,
      width,
      height,
    }
  } finally {
    stage.dispose()
  }
}
