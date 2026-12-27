// SPDX-License-Identifier: Apache-2.0
import { cellStringText, STRING_CELL, STRING_ITEM } from '@gladoffice/ooxml-repair/shared-strings'
import type { SavePackage } from './save-parts'
import { readAttribute } from './sheet-list'

export async function sharedGuides(pkg: SavePackage) {
  const items = new Map<number, string>()
  const path = 'xl/sharedStrings.xml'
  if (!(await pkg.has(path)) || !(await pkg.canPatch(path))) return items
  const xml = await pkg.readText(path)
  if (!xml.includes('<rPh')) return items
  let index = 0
  for (const [item, prefix] of xml.matchAll(STRING_ITEM)) {
    if (prefix === undefined) continue
    if (item.includes('<rPh')) items.set(index, item)
    index++
  }
  return items
}

export function keepGuides(
  original: string,
  replacement: string,
  value: string,
  shared: ReadonlyMap<number, string>,
  decode: (text: string) => string,
): string {
  const item = original.includes('<rPh')
    ? original
    : shared.size && shared.get(Number(original.matchAll(STRING_CELL).next().value?.[1]))
  if (!item) return replacement
  const old = cellStringText(item, decode)
  const limit = Math.min(old.length, value.length)
  let start = 0
  while (start < limit && old[start] === value[start]) start++
  let tail = 0
  while (tail < limit - start && old.at(-1 - tail) === value.at(-1 - tail)) tail++
  const delta = value.length - old.length
  let kept = ''
  for (const [run] of item.matchAll(/<rPh\b[^>]*>[\s\S]*?<\/rPh>/g)) {
    if (Number(readAttribute(run, 'eb')) <= start) kept += run
    else if (Number(readAttribute(run, 'sb')) >= old.length - tail)
      kept += run.replace(/(\s[se]b\s*=\s*["'])(\d+)/g, (_, key, n) => key + (Number(n) + delta))
  }
  if (!kept) return replacement
  const props = item.match(/<phoneticPr\b[^>]*(?:\/>|><\/phoneticPr>)/)?.[0] ?? ''
  return replacement.replace('</is>', () => kept + props + '</is>')
}
