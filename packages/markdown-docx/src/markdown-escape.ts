// SPDX-License-Identifier: Apache-2.0
// What Markdown reads as syntax or as a character reference, outside the inline characters the
// Tiptap manager escapes itself (docs/spec/docs-markdown-ui.md).
import { decodeHTMLStrict } from 'entities/decode'
import { reference } from './line-starts'

/** a line break by reference is a space: written as itself it would end a heading or a table row */
export const decodeReferences = (text: string): string =>
  decodeHTMLStrict(text.replace(/&(?:NewLine|#0*1[03]|#[xX]0*[aAdD]);/g, ' '))

/** a link's or picture's own attributes, without references */
export const decodeAttr = <T>(value: T) =>
  typeof value === 'string' ? decodeReferences(value) : value

// an & stays as it is where nothing after it makes it a reference
const escapeAmp = (text: string) => text.replace(/&(?=#?\w+;)/g, '&amp;')

/** An address between the parentheses of a link or picture. */
export function writtenAddress(address: string): string {
  const escaped = escapeAmp(address)
    .replace(/\\/g, '\\\\')
    .replace(/[\s<>]/g, (char) => reference(char))
  // one level of paired parentheses is part of an address as it stands
  return /^[^()]*(?:\([^()]*\)[^()]*)*$/.test(escaped) ? escaped : escaped.replace(/[()]/g, '\\$&')
}

/** A title between its quotes. */
export const writtenTitle = (title: string): string =>
  escapeAmp(title)
    .replace(/[\\"]/g, '\\$&')
    .replace(/\s*\n\s*/g, ' ')

/** A picture's alt text; readers disagree on `\\` in it, so a backslash there is a reference. */
export const writtenAlt = (alt: string): string =>
  escapeAmp(alt)
    .replace(/\\/g, (char) => reference(char))
    .replace(/[[\]]/g, '\\$&')
    .replace(/\s*\n\s*/g, ' ')
