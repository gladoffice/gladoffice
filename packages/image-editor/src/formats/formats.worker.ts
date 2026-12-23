// SPDX-License-Identifier: Apache-2.0
// The formats loaded on use (docs/spec/image-editor.md, Formats) run here, off the page:
// a large PSD or AVIF takes seconds, and their libraries never share a chunk with the
// editors that use the same ones (UTIF.js in Docs). Each format loads on its first request.
import type { LayerData } from '../codec'
import { flatten, isAdvanced, type Layer, type Pixels } from '../pixels'
import { drawnPixels } from './canvas-codec'
import type { Loss } from './losses'
import type { SaveOptions, TiffCompression } from './save-options'
import type { PaperId } from '../brush/ids'

export type FormatRequest =
  | { op: 'decode-tiff'; bytes: Uint8Array }
  | { op: 'decode-psd'; bytes: Uint8Array }
  | { op: 'decode-gif'; bytes: Uint8Array }
  /** a large picture the page decoded: drawn here at the editor's size (Off the page) */
  | { op: 'draw-bitmap'; bitmap: ImageBitmap; width: number; height: number }
  | { op: 'encode-tiff'; pixels: Pixels; compression: TiffCompression }
  | { op: 'encode-png'; pixels: Pixels; colors: number; dither: boolean }
  | { op: 'encode-webp-lossless'; pixels: Pixels }
  | { op: 'encode-avif'; pixels: Pixels; quality: number }
  | {
      op: 'encode-psd'
      layers: LayerData[]
      width: number
      height: number
      pixels: Pixels
      paper?: PaperId
    }
  | { op: 'encode-gif'; layers: LayerData[]; width: number; height: number; options: SaveOptions }
  | {
      op: 'encode-gif-frames'
      frames: { pixels: Pixels; delay: number }[]
      width: number
      height: number
      plays: number
      colors: number
      dither: boolean
    }

/** the file's own size, when the picture was scaled down to the editor's */
type From = { from: { width: number; height: number } }
/** a layered file at the editor's size; `pixels` its Normal layers flattened, when they are all Normal */
export type LayeredReply = {
  width: number
  height: number
  layers: LayerData[]
  plays?: number
  pixels?: Pixels
  paper?: PaperId
  /** what a PSD holds that a save drops */
  loses?: Loss[]
} & From

export type FormatReply =
  { bytes: Uint8Array } | ({ pixels: Pixels } & Partial<From>) | LayeredReply | { still: true }

/** a decoded picture scaled down to the editor's size (Off the page: here, not on the page) */
async function fitted(pixels: Pixels): Promise<{ pixels: Pixels } & From> {
  const { fitToEditor } = await import('../size/fit-editor')
  return { pixels: fitToEditor(pixels), from: { width: pixels.width, height: pixels.height } }
}

/** a layered file's layers scaled down to the editor's size, and flattened when they are all Normal */
async function fittedLayers(file: {
  width: number
  height: number
  layers: LayerData[]
  plays?: number
}): Promise<LayeredReply> {
  const { fitLayersToEditor } = await import('../size/fit-editor')
  const { width, height, layers } = fitLayersToEditor(file.width, file.height, file.layers)
  const list = layers as unknown as Layer[]
  // PSD's own adjustment layers become ours on the page, which composites them there
  const flat = !isAdvanced(list) && !layers.some((l) => l.psd)
  return {
    ...file,
    width,
    height,
    layers,
    from: { width: file.width, height: file.height },
    ...(flat ? { pixels: flatten(list, width, height) } : {}),
  }
}

/** every buffer of the reply's pixels and bytes, each once: they are transferred, not copied */
export function transfers(reply: FormatReply): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>()
  const add = (data: Uint8Array | Uint8ClampedArray | undefined) => {
    if (data?.buffer instanceof ArrayBuffer && data.buffer.byteLength) found.add(data.buffer)
  }
  if ('bytes' in reply) add(reply.bytes)
  if ('pixels' in reply) add(reply.pixels?.data)
  if ('layers' in reply)
    for (const layer of reply.layers) {
      add(layer.pixels.data)
      add(layer.mask?.pixels.data)
    }
  return [...found]
}

/** the answer to a request (exported for the tests) */
export async function answer(request: FormatRequest): Promise<FormatReply> {
  switch (request.op) {
    case 'decode-tiff':
      return fitted((await import('./tiff')).decodeTiff(request.bytes))
    case 'decode-psd':
      return fittedLayers((await import('./psd')).decodePsd(request.bytes))
    case 'decode-gif': {
      const frames = (await import('./gif-frames')).gifFrames(request.bytes)
      return frames ? fittedLayers(frames) : { still: true }
    }
    case 'draw-bitmap': {
      const { bitmap, width, height } = request
      const pixels = drawnPixels(bitmap, width, height)
      bitmap.close()
      return { pixels }
    }
    case 'encode-tiff':
      return { bytes: (await import('./tiff')).encodeTiff(request.pixels, request.compression) }
    case 'encode-png':
      return {
        bytes: (await import('./png-indexed')).indexedPng(
          request.pixels,
          request.colors,
          request.dither,
        ),
      }
    case 'encode-webp-lossless':
      return { bytes: (await import('./webp-lossless')).webpLossless(request.pixels) }
    case 'encode-avif':
      return {
        bytes: await (await import('./avif-encode')).avifBytes(request.pixels, request.quality),
      }
    case 'encode-psd': {
      const { encodePsd } = await import('./psd')
      return {
        bytes: encodePsd(
          request.layers,
          request.width,
          request.height,
          request.pixels,
          request.paper,
        ),
      }
    }
    case 'encode-gif': {
      const { encodeGif } = await import('./gif')
      return { bytes: encodeGif(request.layers, request.width, request.height, request.options) }
    }
    case 'encode-gif-frames': {
      const { encodeGifFrames } = await import('../animation/gif-out')
      return {
        bytes: encodeGifFrames(
          request.frames,
          request.width,
          request.height,
          request.plays,
          request.colors,
          request.dither,
        ),
      }
    }
  }
}

// the worker scope's class, looked up so that the page's tests can import this file
const WorkerScope = (globalThis as { WorkerGlobalScope?: abstract new () => object })
  .WorkerGlobalScope
if (WorkerScope && self instanceof WorkerScope)
  self.onmessage = async (event: MessageEvent<{ id: number; request: FormatRequest }>) => {
    const { id, request } = event.data
    try {
      const reply = await answer(request)
      self.postMessage({ id, reply }, { transfer: transfers(reply) })
    } catch (error) {
      self.postMessage({ id, error: String(error) })
    }
  }
