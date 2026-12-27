// SPDX-License-Identifier: Apache-2.0
// A workbook's shared strings, for the savers that empty those no cell shows any more.

/** A cell that names a shared string; group 1 is the string's index. */
export const STRING_CELL =
  /\st\s*=\s*["']s["'][^>]*>(?:\s*<(?:\w+:)?f\b(?:[^>]*\/>|[\s\S]*?<\/(?:\w+:)?f>))?\s*<(?:\w+:)?v\b[^>]*>\s*(\d+)/g
export const STRING_ITEM = /<!--[\s\S]*?-->|<((?:\w+:)?)si\b(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1si>)/g

/** Empties the items `isFree` tells by their index; every index stays. */
export function emptyStrings(xml: string, isFree: (index: string) => boolean): string {
  let index = -1
  return xml.replace(STRING_ITEM, (item: string, prefix: string | undefined) =>
    prefix === undefined || !isFree(String((index += 1)))
      ? item
      : `<${prefix}si><${prefix}t/></${prefix}si>`,
  )
}

export function cellStringText(item: string, decode: (text: string) => string): string {
  return Array.from(
    item.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/t>)/g),
    ([, text = '']) => decode(text),
  ).join('')
}

/** Empty items count too, since cells refer to the strings by number. */
export function sharedStringTexts(xml: string, decode: (text: string) => string): string[] {
  return Array.from(xml.matchAll(/<si(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/si>)/g), ([, item = '']) =>
    cellStringText(item, decode),
  )
}
