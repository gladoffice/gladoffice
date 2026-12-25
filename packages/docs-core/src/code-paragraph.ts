// SPDX-License-Identifier: Apache-2.0
// Which paragraphs are code (docs/spec/docs-built-in-styles.md, Code paragraphs): the one question
// for the exports and the assistant.
import type { JSONContent } from '@tiptap/core'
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

/**
 * A paragraph of nothing but text, with a code style or the preset's box and font: a grey box
 * alone is also how people set off a remark.
 */
export function isCodeParagraph(
  { attrs, content = [] }: JSONContent,
  styles?: StyleNames,
): boolean {
  if (!content.every(({ type }) => /^(?:text|hardBreak|docNoteRef)$/.test(type!))) return false
  const { font, shadingFill, borders } = CODE_BLOCK_PRESET
  const inFont = ({ type, marks }: JSONContent) =>
    type !== 'text' || marks?.some(({ attrs: a }) => a?.fontAscii === font || a?.font === font)
  return (
    isCodeStyle(attrs?.styleId, styles) ||
    (attrs?.shadingFill === shadingFill && attrs.borders === borders && content.every(inFont))
  )
}
