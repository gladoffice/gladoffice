// SPDX-License-Identifier: Apache-2.0
// What the reader is told of a conversion (docs/spec/docs-format-entry.md): plain words for the
// converters' codes, each once.
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import { INVALID_BYTES } from '../renderer/markdown-metadata'

type NoteKey = Extract<Parameters<typeof translate>[1], `appFormatNote${string}`>

/** the first that fits; any other code tells of content the format cannot hold as it was */
const NOTES: [RegExp, NoteKey][] = [
  [new RegExp(`^${INVALID_BYTES}$`), 'appFormatNoteBytes'],
  [/^(?:conversion-failed|missing-metadata|invalid-|import-mapping|file-)/, 'appFormatNoteFailed'],
  [/image/, 'appFormatNotePictures'],
  [/link|anchor/, 'appFormatNoteLinks'],
  [/script$|macros|active-content/, 'appFormatNoteScripts'],
  [/hidden-(?:text|section)/, 'appFormatNoteHidden'],
  [
    /unsupported-(?:source-)?mark|formatting|styling|normalization|flattened/,
    'appFormatNoteFormatting',
  ],
]

export function formatNotes(
  lang: Parameters<typeof translate>[0],
  items: readonly MarkdownDiagnostic[],
): string {
  const keys = items.map(
    ({ code }) => NOTES.find(([codes]) => codes.test(code))?.[1] ?? 'appFormatNoteContent',
  )
  return [...new Set(keys)].map((key) => translate(lang, key)).join('; ')
}
