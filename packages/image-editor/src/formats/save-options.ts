// SPDX-License-Identifier: Apache-2.0
// The save options of a Save As (docs/spec/image-editor.md, Full image editor → Formats,
// Save options): what each format offers and where its card starts. Loaded with the first
// Save As or save that needs them, never in the first open.
import { GLADIMAGE_MIMETYPE } from '@gladoffice/platform/zip-head'
import type { LayerData, SaveType } from '../codec'
import type { PictureDoc } from '../doc'
import { QUALITY_START } from '../save-formats'

export type TiffCompression = 'none' | 'lzw' | 'deflate'

/** one format's options; a format reads only its own (codec.ts, encodeLayers) */
export interface SaveOptions {
  /** JPEG, WebP and AVIF: 1–100 */
  quality?: number
  /** WebP: our own lossless writer instead of the canvas's lossy one */
  lossless?: boolean
  /** PNG: the palette's size, 0 for full color; GIF: the colors a frame (16–256) */
  colors?: number
  /** PNG with a palette and GIF: Floyd–Steinberg dithering */
  dither?: boolean
  /** GIF: the frame delay in ms, for a frame without its own */
  delay?: number
  /** GIF: each frame keeps its layer's own delay (a GIF opened with its frames) */
  original?: boolean
  /** ICO: the sides of its pictures in px, those the opened icon had */
  sizes?: number[]
  /** TIFF */
  compression?: TiffCompression
}

export const PNG_COLORS = [0, 256, 128, 64, 32, 16] as const
export const GIF_COLORS = [256, 128, 64, 32, 16] as const
export const TIFF_COMPRESSIONS: readonly TiffCompression[] = ['none', 'lzw', 'deflate']
export const FRAME_MS = 100

/** the format's name on the card */
export const FORMAT_NAMES: Partial<Record<SaveType, string>> = {
  'image/png': 'PNG',
  'image/jpeg': 'JPEG',
  'image/webp': 'WebP',
  'image/avif': 'AVIF',
  'image/gif': 'GIF',
  'image/tiff': 'TIFF',
}

/** whether a Save As in `type` shows the card */
export const hasOptions = (type: SaveType): boolean => FORMAT_NAMES[type] !== undefined

/**
 * Where the card starts for `type` when nothing was chosen for this file and type yet;
 * `timed`: the picture's layers carry a GIF's frame delays, so Use original timing is on.
 */
export function startOptions(type: SaveType, timed = false): SaveOptions {
  switch (type) {
    case 'image/png':
      return { colors: 0, dither: false }
    case 'image/webp':
      return { quality: QUALITY_START[type]!, lossless: false }
    case 'image/jpeg':
    case 'image/avif':
      return { quality: QUALITY_START[type]! }
    case 'image/gif':
      // a delay asks for frames (keepsLayers): the card chooses one, an AI's save does not
      return {
        colors: 256,
        dither: false,
        ...(timed ? { delay: FRAME_MS, original: true } : {}),
      }
    case 'image/tiff':
      return { compression: 'none' }
    default:
      return {}
  }
}

/**
 * whether a file of `type` holds the layers, or their frames, and not one flat picture: as
 * `encodeLayers` (codec.ts) writes it, where only a delay makes frames of plain layers
 */
export const keepsLayers = (
  layers: readonly LayerData[],
  type: SaveType,
  chosen: ReadonlyMap<SaveType, SaveOptions>,
): boolean =>
  type === 'image/vnd.adobe.photoshop' ||
  type === GLADIMAGE_MIMETYPE ||
  (/png|webp|gif/.test(type) && layers.some((l) => l.anim)) ||
  (type === 'image/gif' && !!(chosen.get(type)?.delay || layers.some((l) => l.delay !== undefined)))

/**
 * where the card starts for `type`: the options chosen last for this file and type
 * (`chosen`), else the defaults
 */
export const optionsFor = (
  chosen: ReadonlyMap<SaveType, SaveOptions>,
  doc: PictureDoc,
  type: SaveType,
): SaveOptions =>
  chosen.get(type) ??
  startOptions(
    type,
    doc.layers.some((l) => l.delay !== undefined),
  )
