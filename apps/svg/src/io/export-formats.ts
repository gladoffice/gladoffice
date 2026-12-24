// SPDX-License-Identifier: Apache-2.0
/**
 * The SVG editor's Export dialog formats that run without the dialog (docs/spec/conversions.md
 * 10.7): Optimized SVG, Lottie, dotLottie, video, animated GIF, APNG and animated WebP, as `EditorHandle.exportFormats`
 * lists them.
 * Data only, no Svelte or browser global: the conversion table's generator imports it in Node.
 */
import type { SaveFormat } from '@gladoffice/platform'

export const SVG_EXPORT_FORMATS: SaveFormat[] = [
  // SVGO over the saved artwork, SVGO's defaults but for the documented ones (svg-editor.md)
  { id: 'optimized', extensions: ['svg'], mimeType: 'image/svg+xml' },
  { id: 'lottie', extensions: ['json'], mimeType: 'application/json' },
  // players and hosts serve .lottie as a ZIP; the format has no registered type
  { id: 'dotlottie', extensions: ['lottie'], mimeType: 'application/zip' },
  { id: 'mp4', extensions: ['mp4'], mimeType: 'video/mp4' },
  { id: 'webm', extensions: ['webm'], mimeType: 'video/webm' },
  { id: 'gif', extensions: ['gif'], mimeType: 'image/gif' },
  { id: 'apng', extensions: ['apng', 'png'], mimeType: 'image/apng' },
  // `webp` is the picture batch's still frame (conversions.md 10.7)
  { id: 'animated-webp', extensions: ['webp'], mimeType: 'image/webp' },
]
