// SPDX-License-Identifier: Apache-2.0
// The size of a VML picture: its style may use any CSS unit, and some writers hold the picture
// in a v:rect instead of a v:shape.
import { tagAttr } from '../parse-fields'
import { VML_PICT_RID_RE, vmlStyleDimPx } from '../parse-vml'

/** the style of the VML element holding the picture */
export function vmlPictureStyle(xml: string): string {
  const data = xml.search(VML_PICT_RID_RE)
  const holder = [...xml.slice(0, data < 0 ? 0 : data).matchAll(/<v:(?:shape|rect)\b[^>]*>/g)].at(
    -1,
  )?.[0]
  return (
    (holder && tagAttr(holder, 'v:(?:shape|rect)', 'style')) ??
    tagAttr(xml, 'v:shape', 'style') ??
    ''
  )
}

/** its size, else the one a w:object declares (twips) */
export function vmlPictureSize(xml: string): { widthPx?: number; heightPx?: number } {
  const style = vmlPictureStyle(xml)
  const wTw = Number(tagAttr(xml, 'w:object', 'w:dxaOrig'))
  const hTw = Number(tagAttr(xml, 'w:object', 'w:dyaOrig'))
  const widthPx = vmlStyleDimPx(style, 'width') ?? (wTw > 0 ? Math.round(wTw / 15) : undefined)
  const heightPx = vmlStyleDimPx(style, 'height') ?? (hTw > 0 ? Math.round(hTw / 15) : undefined)
  return {
    ...(widthPx !== undefined ? { widthPx } : {}),
    ...(heightPx !== undefined ? { heightPx } : {}),
  }
}
