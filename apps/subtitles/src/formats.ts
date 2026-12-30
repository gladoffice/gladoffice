// SPDX-License-Identifier: Apache-2.0
// The types Save As offers (docs/spec/subtitles.md, 1): every format the shared package writes.
import type { SaveFormat } from '@gladoffice/platform'
import type { SubtitleFormat } from '@gladoffice/subtitles-core/document'

const type = (id: SubtitleFormat, mimeType: string, ...more: string[]): SaveFormat => ({
  id,
  extensions: [id, ...more],
  mimeType,
})

export const FORMATS: readonly SaveFormat[] = [
  type('srt', 'application/x-subrip'),
  type('vtt', 'text/vtt'),
  type('ass', 'text/x-ssa'),
  type('ssa', 'text/x-ssa'),
  type('sbv', 'text/plain'),
  type('ttml', 'application/ttml+xml', 'dfxp'),
  type('lrc', 'text/plain'),
]

export const formatById = (id: string): SaveFormat | undefined =>
  FORMATS.find((format) => format.id === id)
