// SPDX-License-Identifier: Apache-2.0
// The alternative text of a shape on its label, `p:cNvPr`: its `descr`, or the mark of Office
// 2019 that says it is decorative (docs/spec/document-accessibility.md, Part D).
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
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { escapeXmlAttr } from '../xml-utils'

const DECORATIVE = '{C183D7F6-B498-43B3-948B-1728B52AA6E4}'
/** a shape's own label: the first in its XML, before those of what is in it */
const LABEL = /<p:cNvPr\b(?:"[^"]*"|'[^']*'|[^>"'])*?(?:\/>|>[\s\S]*?<\/p:cNvPr>)/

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
  if (alt) setAttr(label, 'descr', escapeXmlAttr(alt))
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

/** A shape's XML with this alternative text. */
export const withShapeAlt = (xml: string, alt: string | undefined): string =>
  xml.replace(LABEL, (tag) => {
    const label = parse(tag)!.root
    labelAlt(label, alt)
    return serialize(label)
  })
