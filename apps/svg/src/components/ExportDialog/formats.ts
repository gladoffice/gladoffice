// SPDX-License-Identifier: Apache-2.0
// The Export dialog's format tabs, apart from the dialog so the command search lists them
// without loading it (docs/spec/command-search.md, Save as and export types).
import '../../i18n/en-late'

/** Formats rendered frame by frame (docs/spec/svg-editor.md, Export). */
export type MediaFormat = 'mp4' | 'webm' | 'gif' | 'apng' | 'webp' | 'frames'
export type ExportFormat =
  | 'animated-svg'
  | 'optimized-svg'
  | 'static-svg'
  | 'png'
  | 'pdf'
  | 'lottie'
  | 'dotlottie'
  | MediaFormat

export const FORMAT_DETAILS: Record<
  ExportFormat,
  { extension: string; mimeType: string; labelKey: string }
> = {
  // the tabs in this order: the still formats, then the animated ones
  'static-svg': { extension: '.svg', mimeType: 'image/svg+xml', labelKey: 'export.staticSvg' },
  png: { extension: '.png', mimeType: 'image/png', labelKey: 'export.png' },
  pdf: { extension: '.pdf', mimeType: 'application/pdf', labelKey: 'export.pdf' },
  'animated-svg': {
    extension: '.svg',
    mimeType: 'image/svg+xml',
    labelKey: 'export.animatedSvg',
  },
  // SVGO over the saved artwork (docs/spec/svg-editor.md, Optimized SVG)
  'optimized-svg': {
    extension: '.svg',
    mimeType: 'image/svg+xml',
    labelKey: 'export.optimizedSvg',
  },
  lottie: { extension: '.json', mimeType: 'application/json', labelKey: 'export.lottie' },
  // players and hosts serve .lottie as a ZIP; the format has no registered type
  dotlottie: { extension: '.lottie', mimeType: 'application/zip', labelKey: 'export.dotLottie' },
  mp4: { extension: '.mp4', mimeType: 'video/mp4', labelKey: 'export.video.mp4' },
  webm: { extension: '.webm', mimeType: 'video/webm', labelKey: 'export.video.webm' },
  gif: { extension: '.gif', mimeType: 'image/gif', labelKey: 'export.gif' },
  // an APNG is a .png to every viewer, as Design writes it
  apng: { extension: '.png', mimeType: 'image/apng', labelKey: 'export.apng' },
  webp: { extension: '.webp', mimeType: 'image/webp', labelKey: 'export.animatedWebp' },
  frames: { extension: '.zip', mimeType: 'application/zip', labelKey: 'export.frames' },
}

export const FORMATS = Object.keys(FORMAT_DETAILS) as ExportFormat[]

export const MEDIA_FORMATS = new Set<ExportFormat>(['mp4', 'webm', 'gif', 'apng', 'webp', 'frames'])

/** One picture: these also write a part (docs/spec/svg-editor.md, Export of a part). */
export const STILL_FORMATS = new Set<ExportFormat>(['static-svg', 'png', 'pdf', 'optimized-svg'])

/** a tab's `data-command`, and its search entry's id */
export const exportCommand = (format: ExportFormat) => `svg.export.${format}`
