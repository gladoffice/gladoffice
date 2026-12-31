// SPDX-License-Identifier: Apache-2.0
/**
 * The options of a dialog export run without its dialog (docs/spec/conversions.md 10.7):
 * Batch convert's Settings, an editor's `exportAs(format, { settings })` and the defaults
 * both use. Data only, no browser global: the page shows the choices without loading any
 * editor, and each editor takes its defaults from here, so the two cannot drift.
 */

/** which group of options a batchable dialog export takes (`ConversionTarget.options`) */
export type ExportOptionGroup = 'video' | 'gif' | 'images' | 'epub' | 'pdf'

/**
 * A document PDF's markup (docs-pdf-export.md, Markup): `all`, comments in the margin and
 * revisions marked; `none`, the final text without comments
 */
export const PDF_MARKUP = ['all', 'none'] as const
export type PdfMarkup = (typeof PDF_MARKUP)[number]

/** a video's encoder quality, the media library's presets */
export type VideoQuality = 'medium' | 'high' | 'very-high'

export interface ExportSettings {
  /** video: the output height in px (1080 = 1920 × 1080 for 16:9); the document's aspect is kept */
  resolution?: number
  /** video and GIF: frames per second */
  fps?: number
  /** video: the encoder quality */
  videoQuality?: VideoQuality
  /** GIF: the output width in px; the height follows the document's aspect */
  width?: number
  /** page images (JPEG): quality 1–100 */
  quality?: number
  /** page images: the scale (1 = the page's own size in CSS px, or 72 dpi for a PDF page) */
  scale?: number
  /** EPUB: write a table of contents from the headings */
  toc?: boolean
  /** a document's PDF: bookmarks (the PDF's outline) from the headings */
  bookmarks?: boolean
  /** a document's PDF: its comments and revisions for this export; absent, as the editor shows them */
  markup?: PdfMarkup
  /** sound: MP3 or Ogg Opus kbit/s, one of the Save As dialog's rates (an agent's export) */
  bitrate?: number
  /** a design's pages: a range such as `1-3, 5` (1-based); absent, every page */
  pages?: string
  /** a design's PNG: without the page's background (the dialog's Transparent background) */
  transparent?: boolean
  /** a design's PDF: bleed, crop marks and fold marks around each page (docs/spec/leaflets.md) */
  marks?: boolean
  /** a design's video and animated picture: the seconds each page shows */
  perPage?: number
  /** an SVG drawing's Optimized SVG: its text with embedded fonts, as outlines, or font names only */
  text?: 'embed' | 'outline' | 'names'
  /** a workbook's PDF: the sheet to print, by name, made the active one first; absent, the active sheet */
  sheet?: string
  /** a workbook's PDF: every visible sheet in tab order, as Excel's Entire workbook */
  workbook?: boolean
}

/** the choices and start values of each group: the batch's defaults and the editors' */
export const EXPORT_OPTIONS = {
  video: {
    resolution: { choices: [720, 1080], start: 1080 },
    fps: { choices: [30, 60], start: 30 },
    videoQuality: { choices: ['medium', 'high', 'very-high'] as VideoQuality[], start: 'high' },
    perPage: { min: 1, max: 60, start: 5 },
  },
  gif: {
    width: { choices: [360, 480, 720], start: 720 },
    fps: { choices: [10, 15], start: 15 },
    perPage: { min: 1, max: 60, start: 5 },
  },
  images: {
    quality: { min: 1, max: 100, start: 92 },
    scale: { choices: [1, 2, 3], start: 2 },
  },
  epub: {
    toc: { start: true },
  },
  pdf: {
    bookmarks: { start: true },
  },
} as const

/** the start values of one group, as `ExportSettings` */
export function exportDefaults(group: ExportOptionGroup): ExportSettings {
  const options = EXPORT_OPTIONS[group] as Record<string, { start: unknown }>
  return Object.fromEntries(
    Object.entries(options).map(([key, option]) => [key, option.start]),
  ) as ExportSettings
}

/** `given` over the group's start values, each value kept only when it is one of the choices */
export function exportSettingsFor(
  group: ExportOptionGroup,
  given: ExportSettings = {},
): ExportSettings {
  const options = EXPORT_OPTIONS[group] as Record<
    string,
    { start: unknown; choices?: readonly unknown[]; min?: number; max?: number }
  >
  const out: Record<string, unknown> = {}
  for (const [key, option] of Object.entries(options)) {
    const value = (given as Record<string, unknown>)[key]
    const fits =
      value !== undefined &&
      (option.choices
        ? option.choices.includes(value)
        : typeof option.start === 'number'
          ? typeof value === 'number' &&
            Number.isFinite(value) &&
            value >= (option.min ?? -Infinity) &&
            value <= (option.max ?? Infinity)
          : typeof value === typeof option.start)
    out[key] = fits ? value : option.start
  }
  return out as ExportSettings
}

/** `<name>-01.png`: the page's number, padded so the files sort in page order */
export function pictureName(name: string, ext: string, index: number, count: number): string {
  return `${name}-${String(index + 1).padStart(Math.max(2, String(count).length), '0')}.${ext}`
}
