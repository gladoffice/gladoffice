// SPDX-License-Identifier: Apache-2.0
/**
 * What the Picture editor saves (docs/spec/image-editor.md, Formats), as data: the shell
 * offers them (`offeredFormats`), the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'
import type { SaveType } from './codec'

export const FORMATS: SaveFormat[] = [
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'jpeg', extensions: ['jpg', 'jpeg'], mimeType: 'image/jpeg', notice: 'lossy' },
  { id: 'webp', extensions: ['webp'], mimeType: 'image/webp', notice: 'lossy' },
  // loaded on use (docs/spec/image-editor.md, Formats)
  { id: 'avif', extensions: ['avif'], mimeType: 'image/avif', notice: 'lossy' },
  { id: 'tiff', extensions: ['tif', 'tiff'], mimeType: 'image/tiff' },
  { id: 'psd', extensions: ['psd'], mimeType: 'image/vnd.adobe.photoshop' },
  { id: 'gif', extensions: ['gif'], mimeType: 'image/gif', notice: 'lossy' },
  // our own small writers (docs/spec/image-editor.md, Full picture editor → Formats)
  { id: 'tga', extensions: ['tga'], mimeType: 'image/x-tga' },
  { id: 'bmp', extensions: ['bmp'], mimeType: 'image/bmp' },
  // an export: an icon holds at most 256 px, so the tab keeps its picture and file
  // (docs/spec/image-editor.md, ICO out)
  { id: 'ico', extensions: ['ico'], mimeType: 'image/x-icon', notice: 'lossy', export: true },
]

/** the formats with a quality (docs/spec/image-editor.md, Full picture editor → Formats) and the Save As dialog's start */
export const QUALITY_START: Partial<Record<SaveType, number>> = { 'image/jpeg': 90, 'image/webp': 90, 'image/avif': 60 }

// what the browser's canvas really writes, per canvas class (a test stubs its own): Safari's
// writes a PNG when asked for WebP, and a file is never labelled as what it is not
const written = new WeakMap<object, Map<string, Promise<boolean>>>()

/** whether this browser's canvas writes `type` (checked once, on a 1 × 1 canvas with a 2D context) */
export function canvasWrites(type: 'image/png' | 'image/jpeg' | 'image/webp'): Promise<boolean> {
  if (typeof OffscreenCanvas === 'undefined') return Promise.resolve(false)
  let known = written.get(OffscreenCanvas)
  if (!known) written.set(OffscreenCanvas, (known = new Map()))
  let answer = known.get(type)
  if (!answer) {
    // Chromium refuses to encode a canvas that has no rendering context yet
    const probe = new OffscreenCanvas(1, 1)
    probe.getContext('2d')
    answer = probe.convertToBlob({ type }).then(
      (blob) => blob.type === type,
      () => false,
    )
    known.set(type, answer)
  }
  return answer
}

/** the save type for a file name's extension */
export function typeFor(name: string): SaveType {
  const ext = name.toLowerCase().split('.').pop()
  switch (ext) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'avif':
      return 'image/avif'
    case 'tif':
    case 'tiff':
      return 'image/tiff'
    case 'psd':
      return 'image/vnd.adobe.photoshop'
    case 'gif':
      return 'image/gif'
    case 'tga':
      return 'image/x-tga'
    case 'bmp':
      return 'image/bmp'
    case 'ico':
      return 'image/x-icon'
    default:
      return 'image/png'
  }
}
