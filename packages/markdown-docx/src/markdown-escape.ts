// SPDX-License-Identifier: Apache-2.0
// What Markdown reads as syntax or as a character reference, outside the inline characters the
// Tiptap manager escapes itself (docs/spec/docs-markdown-ui.md).
import { decodeHTMLStrict } from 'entities/decode'
import { escapeAmp, reference } from './line-starts'

/** a line break by reference is a space: written as itself it would end a heading or a table row */
export const decodeReferences = (text: string): string =>
  decodeHTMLStrict(text.replace(/&(?:NewLine|#0*1[03]|#[xX]0*[aAdD]);/g, ' '))

/** a link's or picture's own attributes, without references */
export const decodeAttr = <T>(value: T) =>
  typeof value === 'string' ? decodeReferences(value) : value

/** A title between its quotes; a tag in it would read as HTML, which Docs refuses to open. */
export const writtenTitle = (title: string): string =>
  escapeAmp(title)
    .replace(/[\\"]/g, '\\$&')
    .replace(/</g, (char) => reference(char))
    .replace(/\s*\n\s*/g, ' ')

/** A picture's alt text, tags as in a title; readers disagree on `\\` in it, so a backslash there
 *  is a reference. */
export const writtenAlt = (alt: string): string =>
  escapeAmp(alt)
    .replace(/[\\<]/g, (char) => reference(char))
    .replace(/[[\]]/g, '\\$&')
    .replace(/\s*\n\s*/g, ' ')
