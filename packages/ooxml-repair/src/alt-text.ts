// SPDX-License-Identifier: Apache-2.0
// The alternative text of a shape of a presentation or a workbook on its label, `cNvPr`: its
// `descr`, or the mark of Office 2019 that says it is decorative (docs/spec/document-accessibility.md).
import {
  append,
  attr,
  child,
  children,
  decode,
  make,
  parse,
  removeAttr,
  removeEl,
  serialize,
  setAttr,
  walk,
  escapeText,
  type El,
} from './xml'

const DECORATIVE = '{C183D7F6-B498-43B3-948B-1728B52AA6E4}'
/** a shape's own label: the first in its XML, before those of what is in it */
const LABEL = /<((?:\w+:)?)cNvPr\b(?:"[^"]*"|'[^']*'|[^>"'])*?(?:\/>|>[\s\S]*?<\/\1cNvPr>)/

/** a reader turns a line break written as such in an attribute into a space */
const attribute = (text: string) =>
  escapeText(text)
    .replace(/"/g, '&quot;')
    .replace(/\r\n?|\n/g, '&#10;')

const decorativeMarks = (label: El) =>
  walk(label).filter((el) => el.name === 'a:ext' && attr(el, 'uri') === DECORATIVE)

/** What the label of a shape's XML says: '' is decorative, undefined nothing. */
export function shapeAlt(xml: string): string | undefined {
  const label = parse(LABEL.exec(xml)?.[0] ?? '')?.root
  if (!label) return undefined
  const text = decode(attr(label, 'descr') ?? '')
  // the engine's own marks (ink, its charts and 3D models) are not text for a reader
  if (text) return text.startsWith('aislides-') ? undefined : text
  const marked = decorativeMarks(label).some((ext) =>
    children(ext).some((mark) => /^(1|true)$/.test(attr(mark, 'val') ?? '')),
  )
  return marked ? '' : undefined
}

/** Writes it on a label: '' marks the shape as decorative, undefined takes both away. */
export function labelAlt(label: El, alt: string | undefined): void {
  if (alt) setAttr(label, 'descr', attribute(alt))
  else removeAttr(label, 'descr')
  for (const ext of decorativeMarks(label)) {
    const list = ext.parent!
    removeEl(ext)
    if (!children(list).length) removeEl(list)
  }
  if (alt !== '') return
  if (!child(label, 'a:extLst')) append(label, make(label, '<a:extLst></a:extLst>'))
  const list = child(label, 'a:extLst')!
  append(
    list,
    make(
      list,
      `<a:ext uri="${DECORATIVE}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext>`,
    ),
  )
}

/** A shape's XML with this alternative text, in each version the file has of it (`mc:AlternateContent`). */
export function withShapeAlt(xml: string, alt: string | undefined): string {
  const write = (part: string) =>
    part.replace(LABEL, (tag) => {
      const label = parse(tag)!.root
      labelAlt(label, alt)
      return serialize(label)
    })
  const versions = xml.indexOf('<mc:AlternateContent')
  if (versions < 0 || versions > xml.search(LABEL)) return write(xml)
  let [out, from, depth] = ['', 0, 0]
  for (const tag of xml.matchAll(/<(\/?)mc:(AlternateContent|Choice|Fallback)\b[^>]*>/g)) {
    if (tag[2] === 'AlternateContent') depth += tag[1] ? -1 : 1
    else if (depth === 1 && tag[1]) {
      out += write(xml.slice(from, tag.index))
      from = tag.index
    }
  }
  return out + xml.slice(from)
}
