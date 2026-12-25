// SPDX-License-Identifier: Apache-2.0

/**
 * The texts of the shared strings part, one for each item, since cells name them by number: an
 * item may be empty (`<si/>`). The reading above Japanese letters (`rPh`) is no part of a text.
 */
export function sharedStringTexts(xml: string, decode: (text: string) => string): string[] {
  return Array.from(xml.matchAll(/<si(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/si>)/g), ([, item = '']) =>
    Array.from(
      item
        .replace(/<rPh\b[\s\S]*?<\/rPh>/g, () => '')
        .matchAll(/<t(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/t>)/g),
      ([, text = '']) => decode(text),
    ).join(''),
  )
}
