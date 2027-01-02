// SPDX-License-Identifier: Apache-2.0
// The formats loaded on use (docs/spec/image-editor.md, Formats) run here, off the page:
// a large PSD or AVIF takes seconds, and their libraries never share a chunk with the
// editors that use the same ones (UTIF.js in Docs). Each format loads on its first request.
import { withoutHiddenColour } from '@gladoffice/cutout/colour'
import type { LayerData } from '../codec'
import { flatten, isAdvanced, resting, type Layer, type Pixels } from '../pixels'
import { drawnPixels } from './canvas-codec'
import { packed, rest, unpacked } from '../rest'
import type { ImageInfo } from '../agent/info'
import type { OwnParts } from './carry'
import type { DeepFile } from './deep-file'
import type { Finish, finish } from './finish'
import type { GladImage } from './gladimage'
import type { Loss } from './losses'
import type { SaveOptions, TiffCompression } from './save-options'
import type { psdPicture, PsdPicture } from './psd'
import type { PaperId } from '../brush/ids'
import { newerFormatOf, type NewerFormat } from '@gladoffice/platform/newer-format'

export type FormatRequest =
  | { op: 'decode-tiff'; bytes: Uint8Array }
  | { op: 'decode-psd'; bytes: Uint8Array }
  | { op: 'decode-gif'; bytes: Uint8Array }
  | { op: 'decode-tga'; bytes: Uint8Array }
  | { op: 'encode-tga'; pixels: Pixels }
  | { op: 'raw-preview'; bytes: Uint8Array }
  /** a PNG's Info, paper and losses */
  | { op: 'read-png'; bytes: Uint8Array }
  | ({ op: 'finish' } & Finish)
  /** a file of 16 bits a channel from the opened one's samples */
  | ({ op: 'encode-deep' } & DeepFile)
  | { op: 'decode-gladimage'; bytes: Uint8Array }
  /** a large picture the page decoded: drawn here at the editor's size (Off the page) */
  | { op: 'draw-bitmap'; bitmap: ImageBitmap; width: number; height: number }
  | { op: 'encode-tiff'; pixels: Pixels; compression: TiffCompression }
  | { op: 'encode-png'; pixels: Pixels; colors: number; dither: boolean }
  | { op: 'encode-webp-lossless'; pixels: Pixels }
  | { op: 'encode-avif'; pixels: Pixels; quality: number }
  /** one layer's part of a layered file (in-parts.ts); a list of one, as layers at rest cross packed */
  | { op: 'encode-layer-png'; layers: { pixels: Pixels }[] }
  | { op: 'encode-psd-layer'; layers: Parameters<typeof psdPicture>[0][] }
  | {
      op: 'encode-psd'
      /** without their pixels: `made` has what the file holds of them */
      layers: LayerData[]
      made: PsdPicture[]
      width: number
      height: number
      /** the layers flattened */
      pixels: Pixels
      paper?: PaperId | undefined
    }
  | ({ op: 'encode-gladimage' } & GladImage)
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
  paper?: PaperId | undefined
  /** what a PSD holds that a save drops */
  loses?: Loss[]
  /** a .gladimage's Info, and whether a newer minor version wrote it */
  info?: ImageInfo | undefined
  newer?: true
  /** what it holds that is kept, but not drawn */
  undrawn?: Loss[]
  /** what a recovery copy keeps beside its PSD */
  own?: OwnParts | undefined
} & From

/** a camera RAW's embedded JPEG and how it is turned; no `bytes` for a RAW without one */
export type RawReply = { bytes?: Uint8Array; orientation: number }
export type PngReply = {
  info?: ImageInfo | undefined
  paper?: PaperId | undefined
  loses: Loss[]
}

export type FormatReply =
  | { bytes: Uint8Array | undefined }
  | ({ pixels: Pixels } & Partial<From>)
  | LayeredReply
  | { still: true }
  | { picture: PsdPicture }
  /** a file of a newer major version: an error crosses the worker as text only */
  | { newerFormat: NewerFormat }
  | RawReply
  | PngReply
  | ReturnType<typeof finish>

/** a decoded picture scaled down to the editor's size (Off the page: here, not on the page) */
async function fitted(pixels: Pixels): Promise<{ pixels: Pixels } & From> {
  const { fitToEditor } = await import('../size/fit-editor')
  return { pixels: fitToEditor(pixels), from: { width: pixels.width, height: pixels.height } }
}

/** a layered file's layers scaled down to the editor's size, and flattened when they are all Normal */
async function fittedLayers(file: Omit<LayeredReply, 'from'>): Promise<LayeredReply> {
  const { fitLayersToEditor } = await import('../size/fit-editor')
  const { width, height, layers } = fitLayersToEditor(file.width, file.height, file.layers)
  const list = layers as unknown as Layer[]
  // PSD's own adjustment layers become ours on the page, which composites them there
  const flat = !file.own?.adjustments?.length && !isAdvanced(list)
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
  if ('picture' in reply) for (const { data } of reply.picture.channels) add(data)
  if ('layers' in reply)
    for (const layer of reply.layers) {
      add((resting.get(layer.pixels)?.pixels ?? layer.pixels).data)
      add(layer.mask?.pixels.data)
    }
  return [...found]
}

/** gives memory back at once that a collection may leave for seconds (ES2024; without it, it waits) */
function free(used: (Uint8Array | Uint8ClampedArray | undefined)[]): void {
  for (const data of used)
    (data?.buffer as { transfer?(length: number): unknown } | undefined)?.transfer?.(0)
}

/** the answer to a request (exported for the tests) */
export async function answer(request: FormatRequest): Promise<FormatReply> {
  switch (request.op) {
    case 'decode-tiff':
      return fitted((await import('./tiff')).decodeTiff(request.bytes))
    case 'decode-psd':
      return fittedLayers((await import('./psd')).decodePsd(request.bytes))
    case 'decode-gladimage': {
      const { readGladImage, unpackGladImage } = await import('./gladimage')
      try {
        return await fittedLayers(readGladImage(unpackGladImage(request.bytes)))
      } catch (error) {
        const newerFormat = newerFormatOf(error)
        if (newerFormat) return { newerFormat }
        throw error
      }
    }
    case 'decode-gif': {
      const frames = (await import('./gif-frames')).gifFrames(request.bytes)
      return frames ? fittedLayers(frames) : { still: true }
    }
    case 'decode-tga':
      return fitted((await import('./tga')).decodeTga(request.bytes))
    case 'encode-tga':
      return { bytes: (await import('./tga')).encodeTga(request.pixels) }
    case 'raw-preview': {
      const found = (await import('./raw-preview')).rawPreview(request.bytes)
      // its own copy: the reply's buffer is transferred, and the preview is a part of the file
      return found
        ? { bytes: found.jpeg.slice(), orientation: found.orientation }
        : { orientation: 1 }
    }
    case 'read-png': {
      const { pngLosses, readPngInfo, readPngPaper } = await import('./png-info')
      const { bytes } = request
      return {
        info: readPngInfo(bytes),
        paper: readPngPaper(bytes),
        loses: pngLosses(bytes),
      }
    }
    case 'finish':
      return (await import('./finish')).finish(request)
    case 'encode-deep':
      return { bytes: (await import('./deep-file')).deepFile(request) }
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
    case 'encode-layer-png':
      return { bytes: (await import('./layer-png')).layerPng(request.layers[0]!.pixels) }
    case 'encode-psd-layer':
      return { picture: (await import('./psd')).psdPicture(request.layers[0]!) }
    case 'encode-psd': {
      const { encodePsd } = await import('./psd')
      const { layers, width, height, pixels, paper, made } = request
      const file = encodePsd(layers, width, height, withoutHiddenColour(pixels), paper, made)
      // the file alone, without the room its writer left, and its parts given up first
      free([pixels.data, ...made.flatMap(({ channels }) => channels.map(({ data }) => data))])
      const bytes = file.slice()
      free([file])
      return { bytes }
    }
    case 'encode-gladimage': {
      const { gladImageEntries, packGladImage } = await import('./gladimage')
      return { bytes: packGladImage(gladImageEntries(request)) }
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
      const reply = await answer(
        'layers' in request
          ? ({ ...request, layers: unpacked<{ pixels: Pixels }>(request.layers) } as FormatRequest)
          : request,
      )
      if ('layers' in reply) for (const { pixels } of reply.layers) rest(pixels)
      const transfer = transfers(reply)
      self.postMessage(
        { id, reply: 'layers' in reply ? { ...reply, layers: packed(reply.layers) } : reply },
        { transfer },
      )
    } catch (error) {
      self.postMessage({ id, error: String(error) })
    }
  }
