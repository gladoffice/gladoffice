// SPDX-License-Identifier: Apache-2.0
// The formats loaded on use (docs/spec/image-editor.md, Formats) run here, off the page:
// a large PSD or AVIF takes seconds, and their libraries never share a chunk with the
// editors that use the same ones (UTIF.js in Docs). Each format loads on its first request.
import type { LayerData } from '../codec'
import type { Pixels } from '../pixels'
import type { SaveOptions, TiffCompression } from './save-options'

export type FormatRequest =
  | { op: 'decode-tiff'; bytes: Uint8Array }
  | { op: 'decode-psd'; bytes: Uint8Array }
  | { op: 'decode-gif'; bytes: Uint8Array }
  | { op: 'encode-tiff'; pixels: Pixels; compression: TiffCompression }
  | { op: 'encode-png'; pixels: Pixels; colors: number; dither: boolean }
  | { op: 'encode-webp-lossless'; pixels: Pixels }
  | { op: 'encode-avif'; pixels: Pixels; quality: number }
  | { op: 'encode-psd'; layers: LayerData[]; width: number; height: number; pixels: Pixels }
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

export type FormatReply =
  | { bytes: Uint8Array }
  | { pixels: Pixels }
  | { width: number; height: number; layers: LayerData[]; plays?: number }
  | { still: true }

async function run(request: FormatRequest): Promise<FormatReply> {
  switch (request.op) {
    case 'decode-tiff':
      return { pixels: (await import('./tiff')).decodeTiff(request.bytes) }
    case 'decode-psd':
      return (await import('./psd')).decodePsd(request.bytes)
    case 'decode-gif':
      return (await import('./gif-frames')).gifFrames(request.bytes) ?? { still: true }
    case 'encode-tiff':
      return { bytes: (await import('./tiff')).encodeTiff(request.pixels, request.compression) }
    case 'encode-png':
      return { bytes: (await import('./png-indexed')).indexedPng(request.pixels, request.colors, request.dither) }
    case 'encode-webp-lossless':
      return { bytes: (await import('./webp-lossless')).webpLossless(request.pixels) }
    case 'encode-avif':
      return { bytes: await (await import('./avif-encode')).avifBytes(request.pixels, request.quality) }
    case 'encode-psd': {
      const { encodePsd } = await import('./psd')
      return { bytes: encodePsd(request.layers, request.width, request.height, request.pixels) }
    }
    case 'encode-gif': {
      const { encodeGif } = await import('./gif')
      return { bytes: encodeGif(request.layers, request.width, request.height, request.options) }
    }
    case 'encode-gif-frames': {
      const { encodeGifFrames } = await import('../animation/gif-out')
      return { bytes: encodeGifFrames(request.frames, request.width, request.height, request.plays, request.colors, request.dither) }
    }
  }
}

self.onmessage = async (event: MessageEvent<{ id: number; request: FormatRequest }>) => {
  const { id, request } = event.data
  try {
    self.postMessage({ id, reply: await run(request) })
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
