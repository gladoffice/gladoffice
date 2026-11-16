// SPDX-License-Identifier: Apache-2.0
/**
 * What the artboard editor saves and exports (docs/spec/editors.md, Save as type; Export),
 * as data: the mount offers them, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'
import type { DocKind } from '../types'

export const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const PPTX_TYPES: Record<string, string> = {
  pptm: 'application/vnd.ms-powerpoint.presentation.macroEnabled.12',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
}
export const pptxType = (name: string) =>
  PPTX_TYPES[name.split('.').pop()!.toLowerCase()] ?? PPTX_MIME
/** Save as type through the converter (docs/spec/editors.md, Save as type) */
export const CONVERTED_TYPES = {
  ppt: 'application/vnd.ms-powerpoint',
  odp: 'application/vnd.oasis.opendocument.presentation',
} as const
export type ConvertedFormat = keyof typeof CONVERTED_TYPES

/** decks and designs export to PowerPoint; websites and apps do not */
export const exportsToSlides = (kind: DocKind) => kind === 'deck' || kind === 'design'

/**
 * Save as type of a deck opened from PowerPoint: its own type (pptm and ppsx stay
 * themselves, everything else is pptx), then what the converter writes here
 */
export function pptxSaveFormats(
  fileName: string,
  convertible: readonly ConvertedFormat[],
): SaveFormat[] {
  const native = /\.(pptm|ppsx)$/i.exec(fileName)?.[1]?.toLowerCase() ?? 'pptx'
  return [
    { id: native, extensions: [native], mimeType: pptxType(fileName) },
    ...convertible.map((id) => ({
      id,
      extensions: [id],
      mimeType: CONVERTED_TYPES[id],
      notice: 'converter' as const,
    })),
  ]
}

/**
 * the Export dialog's formats: PDF (all pages), PNG (the current page), ZIP (every page as
 * PNG), a deck's handouts (Word), PowerPoint (a deck or a design, when the host can write
 * it), Word (a design)
 */
export const exportFormats = (kind: DocKind, pptx: boolean): SaveFormat[] => [
  { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'zip', extensions: ['zip'], mimeType: 'application/zip' },
  ...(kind === 'deck' ? [{ id: 'handouts', extensions: ['docx'], mimeType: DOCX_MIME }] : []),
  ...(pptx && exportsToSlides(kind)
    ? [{ id: 'pptx', extensions: ['pptx'], mimeType: PPTX_MIME }]
    : []),
  ...(kind === 'design' ? [{ id: 'docx', extensions: ['docx'], mimeType: DOCX_MIME }] : []),
]
