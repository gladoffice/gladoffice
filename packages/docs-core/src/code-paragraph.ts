// SPDX-License-Identifier: Apache-2.0
// Which paragraphs are code (docs/spec/docs-built-in-styles.md, Code paragraphs): the one question
// for the exports and the assistant.
import type { StyleInfo } from '@gladoffice/docx-engine'

/** the look of the assistant's `<pre>`, which has no style */
export const CODE_BLOCK_PRESET = {
  font: 'Consolas',
  shadingFill: 'F2F2F2',
  borders: 'tblr',
} as const

export type StyleNames = ReadonlyMap<string, Pick<StyleInfo, 'name'>>

/**
 * Word's own code style (HTML Preformatted, macro), LibreOffice's (Preformatted Text), Pandoc's
 * (Source Code) and the usual names people give theirs. The whole name: a "Unit Code" is none.
 */
const CODE_STYLE_NAME =
  /^(?:html ?preformatted|preformatted ?text|macro(?: ?text)?|(?:source|program)? ?code(?: ?(?:block|text|example|sample|snippet|listing))?)$/i

export const isCodeStyle = (styleId: unknown, styles?: StyleNames): boolean =>
  typeof styleId === 'string' && CODE_STYLE_NAME.test(styles?.get(styleId)?.name.trim() ?? styleId)

export const isCodeParagraph = (
  attrs: Record<string, unknown> | undefined,
  styles?: StyleNames,
): boolean =>
  (attrs?.shadingFill === CODE_BLOCK_PRESET.shadingFill &&
    attrs?.borders === CODE_BLOCK_PRESET.borders) ||
  isCodeStyle(attrs?.styleId, styles)
