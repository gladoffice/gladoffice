// SPDX-License-Identifier: Apache-2.0
/**
 * What the artboard editor saves and exports (docs/spec/editors.md, Save as type; Export),
 * as data: the mount offers them, the conversion table lists them (conversions.md, 10.1).
 */
import type { OfficeFile, SaveFormat } from '@gladoffice/platform'
import { isGladPackage } from '@gladoffice/platform/zip-head'
import type { DocKind } from '../types'

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
/** PowerPoint files Slides opens: a deck, a macro-enabled deck, a show */
export const isPptx = (file: OfficeFile) => /\.(pptx|pptm|ppsx)$/i.test(file.name)

/** Media type of `.glad` files: a ZIP package (docs/spec/editors/design.md, The .glad file). */
export const GLADOFFICE_MIME = 'application/vnd.gladoffice.design+zip'
export const ZIP_MIME = 'application/zip'
/** A composition the shell names `.glad` and gives its own media type. */
export const isCompositionFile = (file: OfficeFile) =>
  file.mimeType === 'text/html' || (file.mimeType === ZIP_MIME && !isGladPackage(file.bytes))

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PPTX_TYPES: Record<string, string> = {
  pptm: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
}
export const pptxType = (name: string) =>
  PPTX_TYPES[name.split('.').pop()!.toLowerCase()] ?? PPTX_MIME
/** Save as type of a `.glad` document: the ZIP file, and the same package as a folder to keep
 * in git, which the shell offers only where it can write folders (docs/spec/editors/design.md,
 * The folder form); the editor writes both the same way. Both embed fonts, so the Save As
 * dialog shows its Embed fonts row (docs/spec/font-embedding.md, 2) */
export const GLAD_SAVE_FORMATS: SaveFormat[] = [
  { id: 'glad', extensions: ['glad'], mimeType: GLADOFFICE_MIME, fonts: true },
  { id: 'glad_folder', extensions: ['glad'], mimeType: GLADOFFICE_MIME, folder: true, fonts: true },
]

/** Save as type through the converter (docs/spec/editors.md, Save as type) */
export const CONVERTED_TYPES = {
  ppt: 'application/vnd.ms-powerpoint',
  odp: 'application/vnd.oasis.opendocument.presentation',
} as const
export type ConvertedFormat = keyof typeof CONVERTED_TYPES

/** How long the mount waits for the converter's answers before listing the formats. */
const PROBE_MS = 5_000

/** The converted formats the converter can write here, asked once, at most PROBE_MS. */
export async function writableFormats(context: {
  canConvertFromPptx?: (to: ConvertedFormat) => Promise<boolean>
}): Promise<ConvertedFormat[]> {
  const probe = context.canConvertFromPptx
  if (!probe) return []
  const writable: ConvertedFormat[] = []
  await Promise.race([
    Promise.all(
      (['ppt', 'odp'] as const).map((format) =>
        probe(format).then(
          (yes) => void (yes && writable.push(format)),
          () => {},
        ),
      ),
    ),
    new Promise((resolve) => setTimeout(resolve, PROBE_MS)),
  ])
  return (['ppt', 'odp'] as const).filter((format) => writable.includes(format))
}

/** decks and designs export to PowerPoint; websites and apps do not */
export const exportsToSlides = (kind: DocKind) => kind === 'deck' || kind === 'design'

/**
 * Save as type of a deck opened from PowerPoint: its own type, which embeds fonts (pptm and ppsx stay
 * themselves, everything else is pptx), a pptm's pptx (without its macros, with the macros
 * notice when it holds a VBA project: docs/spec/conversions.md, 11), then what the converter
 * writes here
 */
export function pptxSaveFormats(
  fileName: string,
  convertible: readonly ConvertedFormat[],
  macros = false,
): SaveFormat[] {
  const native = /\.(pptm|ppsx)$/i.exec(fileName)?.[1]?.toLowerCase() ?? 'pptx'
  return [
    { id: native, extensions: [native], mimeType: pptxType(fileName), fonts: true },
    ...(native === 'pptm'
      ? [
          {
            id: 'pptx',
            extensions: ['pptx'],
            mimeType: PPTX_MIME,
            fonts: true as const,
            ...(macros ? { notice: 'macros' as const } : {}),
          },
        ]
      : []),
    ...convertible.map((id) => ({
      id,
      extensions: [id],
      mimeType: CONVERTED_TYPES[id],
      notice: 'converter' as const,
      ...(macros ? { macros: true as const } : {}),
    })),
  ]
}

/** decks and designs (a video document too) play as video and GIF; websites and apps do not */
export const playsAsVideo = (kind: DocKind) =>
  kind === 'deck' || kind === 'design' || kind === 'video'

/** a video document or a deck exports as a Remotion project (docs/spec/video.md, 13) */
export const exportsToRemotion = (kind: DocKind) => kind === 'video' || kind === 'deck'

/** the Export dialog's HTML by default: a website or app as a folder, the rest as one file */
export const htmlOutputFor = (kind: DocKind): 'folder' | 'single' =>
  kind === 'site' || kind === 'app' ? 'folder' : 'single'

/**
 * the Export dialog's formats (docs/spec/conversions.md, 10.7): PDF (all pages), PNG (the
 * current page), ZIP (every page as PNG), a deck's handouts (Word), PowerPoint (a deck or a
 * design, when the host can write it), Word (a design); then every page as JPEG (one zip),
 * every page as SVG (one zip), HTML, video (MP4, WebM), animated GIF, APNG and animated WebP
 * and HyperFrames where the document plays as video, a video's or deck's Remotion project, a
 * website or app's Astro and Hugo projects, and the Project file (.glad) of a deck opened from
 * PowerPoint (`fromPptx`: a .glad's own save is that file already).
 * An APNG's first extension is `apng` and a bundle's its id: the
 * conversion table names targets by it, and `png` and `zip` name other exports (10.7).
 */
export const exportFormats = (kind: DocKind, pptx: boolean, fromPptx = false): SaveFormat[] => [
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'zip', extensions: ['zip'], mimeType: 'application/zip' },
  ...(kind === 'deck' ? [{ id: 'handouts', extensions: ['docx'], mimeType: DOCX_MIME }] : []),
  ...(pptx && exportsToSlides(kind)
    ? [{ id: 'pptx', extensions: ['pptx'], mimeType: PPTX_MIME }]
    : []),
  ...(kind === 'design' ? [{ id: 'docx', extensions: ['docx'], mimeType: DOCX_MIME }] : []),
  { id: 'jpeg', extensions: ['jpg'], mimeType: 'image/jpeg' },
  { id: 'svg', extensions: ['svg'], mimeType: 'image/svg+xml' },
  { id: 'html', extensions: ['html'], mimeType: 'text/html' },
  ...(playsAsVideo(kind)
    ? [
        { id: 'mp4', extensions: ['mp4'], mimeType: 'video/mp4' },
        { id: 'webm', extensions: ['webm'], mimeType: 'video/webm' },
        { id: 'gif', extensions: ['gif'], mimeType: 'image/gif' },
        { id: 'apng', extensions: ['apng', 'png'], mimeType: 'image/apng' },
        { id: 'webp', extensions: ['webp'], mimeType: 'image/webp' },
        { id: 'hyperframes', extensions: ['hyperframes', 'zip'], mimeType: 'application/zip' },
      ]
    : []),
  ...(exportsToRemotion(kind)
    ? [{ id: 'remotion', extensions: ['remotion', 'zip'], mimeType: 'application/zip' }]
    : []),
  ...(kind === 'site' || kind === 'app'
    ? [
        { id: 'astro', extensions: ['astro', 'zip'], mimeType: 'application/zip' },
        { id: 'hugo', extensions: ['hugo', 'zip'], mimeType: 'application/zip' },
      ]
    : []),
  ...(fromPptx ? [{ id: 'glad', extensions: ['glad'], mimeType: GLADOFFICE_MIME }] : []),
]
