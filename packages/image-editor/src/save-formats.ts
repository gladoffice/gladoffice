// SPDX-License-Identifier: Apache-2.0
/**
 * What the Picture editor saves (docs/spec/image-editor.md, Formats), as data: the shell
 * offers them (`offeredFormats`), the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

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
