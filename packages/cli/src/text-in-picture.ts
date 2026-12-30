// SPDX-License-Identifier: Apache-2.0
import { pictureTextSample } from '@gladoffice/pdf-text/picture-sample'

/**
 * What a PDF export says of the words that are in its page pictures only (`pictureTexts` of
 * `@gladoffice/pdf-text`; docs/spec/conversions.md, Export front door): none for no such word.
 */
export function pictureTextNote(texts: readonly string[]): string | undefined {
  const { size } = new Set(texts)
  if (!size) return undefined
  const count =
    size === 1
      ? '1 text of the PDF, which is part of a page picture'
      : `${size} texts of the PDF, which are part of the page pictures`
  return `search and copy do not find ${count}: ${pictureTextSample(texts)}`
}
