// SPDX-License-Identifier: Apache-2.0
import { LINK_SOURCE_PREFIX } from '../link-fields'
import { attrsOfTag } from './block-revision-xml'

type Place = { paragraph: { size: number; note?: number }; offset: number }
export const linkSourceName = new RegExp(`^${LINK_SOURCE_PREFIX}\\d+$`)

/** Only endpoints on readable run boundaries can travel with the text. A paragraph's
 * final size is known after its close, including for bookmarks that end before it. */
export function textBookmarks(xml: string) {
  if (!xml.includes('<w:bookmarkStart')) return
  const ranges = new Map<string, { name: string; bookmark?: true; across?: boolean }>()
  const open = new Map<string, { name: string; start?: Place }>()
  let paragraph: Place['paragraph'] | undefined
  const whole: { id: string; end: Place }[] = []
  let nested = 0
  let field = 0
  const place = () =>
    paragraph && !nested && !field ? { paragraph, offset: paragraph.size } : undefined
  const tags =
    /<(\/?)w:(p|sdt|hyperlink|fldSimple|fldChar|bookmarkStart|bookmarkEnd|t|delText|br|cr|tab(?=\s*\/?>)|ptab|drawing|pict|sym|footnoteReference|endnoteReference)\b[^>]*>/g
  for (const [tag, close, kind] of xml.matchAll(tags)) {
    if (kind === 'p') paragraph = close || tag.endsWith('/>') ? undefined : { size: 0 }
    else if (kind === 'sdt' || kind === 'hyperlink' || kind === 'fldSimple') {
      if (!tag.endsWith('/>')) nested += close ? -1 : 1
    } else if (!close && kind === 'fldChar') {
      const type = attrsOfTag(tag)['w:fldCharType']
      field += type === 'begin' ? 1 : type === 'end' ? -1 : 0
    } else if (!close && (kind === 'bookmarkStart' || kind === 'bookmarkEnd')) {
      const attrs = attrsOfTag(tag)
      const id = attrs['w:id']!
      if (kind === 'bookmarkStart') open.set(id, { name: attrs['w:name']!, start: place() })
      else {
        const entry = open.get(id)
        open.delete(id)
        if (!entry?.name) continue
        const { name, start } = entry
        const end = place()
        if (linkSourceName.test(name)) ranges.set(id, { name })
        else if (start && end?.offset) {
          const across = start.paragraph !== end.paragraph
          if (across) {
            if (start.offset === start.paragraph.size) continue
          } else {
            if (start.offset === end.offset) continue
            if (end.paragraph.note === end.offset && end.offset === start.offset + 1) continue
            if (!start.offset) whole.push({ id, end })
          }
          ranges.set(id, { name, bookmark: true, across })
        }
      }
    } else if (!close && paragraph) {
      paragraph.size++
      if (kind === 'footnoteReference' || kind === 'endnoteReference')
        paragraph.note = paragraph.size
    }
  }
  for (const { id, end } of whole) if (end.offset === end.paragraph.size) ranges.delete(id)
  return ranges
}
