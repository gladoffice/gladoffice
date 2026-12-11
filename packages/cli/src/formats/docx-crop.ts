// SPDX-License-Identifier: Apache-2.0
// crop_picture headless (docs/spec/agent-editors.md, Headless parity): the Crop dialog's raster
// crop with the app's own crop rule and picture attrs (docs-core); PNG and GIF are cut in plain
// JavaScript, a JPEG through the local browser's codec, as `image apply` reads and writes one.
import { PNG } from 'pngjs'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import type { OpenDocument } from './docx'
import type { ApplyOptions } from './docx-apply'
import { imageSize } from './image-size'

// the whole picture is decoded (docs-shared-agent.md, cropPicture): 256 MB of pixels at most
const MAX_CROP_PIXELS = 64_000_000

export async function cropPicture(
  doc: OpenDocument,
  op: Record<string, unknown>,
  opts: ApplyOptions,
): Promise<{ output?: string; error?: string }> {
  const { pictureTools, imageActions } = doc.mods
  const target = pictureTools.pictureBlock(doc.editor.state.doc, op.blockIndex, op.pictureIndex)
  if ('error' in target) return { error: target.error }
  const resolved = pictureTools.resolveCrop(op)
  if ('error' in resolved) return { error: resolved.error }
  const source = /^data:image\/(png|jpeg|gif);base64,(.*)$/s.exec(
    String(target.attrs.imageDataUrl ?? ''),
  )
  if (!source) return { error: `the image of block ${op.blockIndex} cannot be cropped here` }
  const [, type, base64] = source as unknown as [string, 'png' | 'jpeg' | 'gif', string]
  const bytes = new Uint8Array(Buffer.from(base64, 'base64'))
  const header = imageSize(bytes)
  if (header && header.width * header.height > MAX_CROP_PIXELS)
    return {
      error: `the picture of block ${op.blockIndex} is over 64 megapixels (${header.width}x${header.height}); crop it in the editor`,
    }
  const browser =
    type === 'jpeg'
      ? (await import('./image-browser')).pictureBrowser(opts.ctx?.env ?? process.env)
      : undefined
  let out: Uint8Array
  let size: { width: number; height: number }
  try {
    const pixels = await decode(type, bytes, browser)
    const { sx, sy, sw, sh } = imageActions.cropBox(resolved.crop, pixels.width, pixels.height)
    // the canvas's size: a box rounded past the edge keeps its transparent column or row
    const [width, height] = [sw, sh]
    const kept = new PNG({ width, height })
    const inside = Math.min(sw, pixels.width - sx) * 4
    for (let y = 0; y < Math.min(sh, pixels.height - sy); y++) {
      const from = ((sy + y) * pixels.width + sx) * 4
      kept.data.set(pixels.data.subarray(from, from + inside), y * width * 4)
    }
    size = { width, height }
    // JPEG stays JPEG at the canvas's 0.92, the others become PNG (cropImageDataUrl)
    if (browser)
      out = await browser.encode(
        { width, height, data: new Uint8ClampedArray(kept.data) },
        'image/jpeg',
        92,
      )
    else {
      // a grey source stays grey (with alpha): its iCCP may be a grey profile, which PNG allows
      // only on grey samples (colour type in IHDR, byte 25; bit 2 is colour)
      const grey = type === 'png' && (bytes[25]! & 2) === 0
      out = new Uint8Array(PNG.sync.write(kept, grey ? { colorType: 4 } : {}))
      // pngjs hands the samples back as stored, not colour-managed as a canvas draws them, so
      // they keep the source's colour space (a Display P3 screenshot's iCCP)
      if (type === 'png') {
        const { withPngChunks, PNG_COLOUR_CHUNKS } =
          await import('@gladoffice/image-editor/formats/png-info')
        out = withPngChunks(out, bytes, PNG_COLOUR_CHUNKS)
      }
    }
  } catch (err) {
    return { error: `the picture could not be cropped (${(err as Error).message})` }
  } finally {
    await browser?.close()
  }
  const image = {
    base64: Buffer.from(out).toString('base64'),
    mime: browser ? ('image/jpeg' as const) : ('image/png' as const),
  }
  const attrs = imageActions.replacedPictureAttrs(target.attrs, image, size)
  const { tr } = doc.editor.state
  doc.editor.view.dispatch(pictureTools.setPictureAttrs(tr, target.pos, target.node, attrs))
  doc.mods.tools.markDocSeen(doc.editor)
  return {
    output: `Cropped the picture in block ${op.blockIndex} (now ${attrs.imageWidthPx}x${attrs.imageHeightPx}px).`,
  }
}

async function decode(
  type: 'png' | 'jpeg' | 'gif',
  bytes: Uint8Array,
  browser: { decode(bytes: Uint8Array, what: string): Promise<Pixels> } | undefined,
): Promise<Pixels> {
  if (browser) return browser.decode(bytes, 'the JPEG picture')
  if (type === 'png') {
    const png = PNG.sync.read(Buffer.from(bytes))
    const data = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length)
    return { width: png.width, height: png.height, data }
  }
  // the canvas draws an animation's first frame
  const first = (await import('@gladoffice/image-editor/formats/gif-frames')).firstGifFrame(bytes)
  if (!first) throw new Error('no frame')
  return first
}
