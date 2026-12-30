// SPDX-License-Identifier: Apache-2.0
// A list part that ends in the middle (docs/spec/quality.md, Malformed files) keeps its whole
// lists: the reader stops at a tag without an end, and the text needs none of them to open.
import type JSZip from 'jszip'

const PART = 'word/numbering.xml'
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const LIST =
  /<w:(numPicBullet|abstractNum|num|numIdMacAtCleanup)(?=[\s/>])(?:[^>]*\/>|[^>]*>[\s\S]*?<\/w:\1>)/g
const cut = new WeakSet<JSZip>()

/** Whether lists of this package were left out. */
export const listsLeftOut = (zip: JSZip): boolean => cut.has(zip)

export async function keepWholeLists(zip: JSZip): Promise<void> {
  const xml = await zip.file(PART)?.async('string')
  // UTF-16 read as UTF-8 has a NUL beside every letter
  if (!xml || xml.includes('\0')) return
  if (/<\/(?:[\w.-]+:)?numbering\s*>|<(?:[\w.-]+:)?numbering\b[^>]*\/>/.test(xml)) return
  const head = /^[\s\S]*?<w:numbering\b[^>]*>/.exec(xml)?.[0] ?? `<w:numbering xmlns:w="${W}">`
  zip.file(PART, `${head}${(xml.match(LIST) ?? []).join('')}</w:numbering>`)
  cut.add(zip)
}
