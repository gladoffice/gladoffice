// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Drawing eligibility and identity follow docx-engine/src/generate.ts; the engine stays unchanged.
import {
  applyShapeWrapAt,
  type ImageWrap,
  type ShapeDrawingLocation,
} from '@gladoffice/docx-engine'

/** The same top-level drawing scope as the engine, preserving all original bytes. */
function drawings(xml: string): Array<{ from: number; to: number; xml: string }> {
  const result: Array<{ from: number; to: number; xml: string }> = []
  let depth = 0
  let from = 0
  for (const match of xml.matchAll(/<\/?w:drawing\b[^>]*>/g)) {
    if (match[0].endsWith('/>')) continue
    if (match[0].startsWith('</')) {
      if (depth > 0 && --depth === 0) {
        const to = match.index + match[0].length
        result.push({ from, to, xml: xml.slice(from, to) })
      }
    } else if (depth++ === 0) from = match.index
  }
  return result
}

function isBoxDrawing(xml: string): boolean {
  if (xml.includes('<w:txbxContent')) {
    for (const match of xml.matchAll(
      /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:tab>\s*<\/w:tab>|<w:br\/>|<w:cr\/>/g,
    )) {
      if (match[1] === undefined || match[1] !== '') return true
    }
  }
  return (
    /<a:prstGeom[^>]*prst="(?:line|straightConnector1|bentConnector[2345]|curvedConnector[2345])"/.test(
      xml,
    ) && xml.includes('<wp:wrapSquare')
  )
}

/** Persist the existing picture-left/right menu intent for alignment-based shapes. */
export function applyShapeWrapForSaveAt(
  paragraphXml: string,
  location: ShapeDrawingLocation,
  wrap: ImageWrap | null,
  zOrder?: number,
): string {
  const wrapped = applyShapeWrapAt(paragraphXml, location, wrap, zOrder)
  if (wrap !== 'square-left' && wrap !== 'square-right') return wrapped
  const candidates = drawings(wrapped)
  const selected = location.shapeId
    ? candidates.find(
        (drawing) => /<wps:cNvPr\b[^>]*\bid="([^"]+)"/.exec(drawing.xml)?.[1] === location.shapeId,
      )
    : location.drawingIndex !== undefined
      ? candidates[location.drawingIndex]
      : candidates.filter((drawing) => isBoxDrawing(drawing.xml))[location.boxIndex]
  if (!selected) return wrapped
  // The first anchor header belongs to this drawing, before any nested drawing
  // in its textbox. Explicit posOffset and every other anchor byte stay intact.
  const next = selected.xml.replace(/<wp:anchor\b[^>]*>[\s\S]*?<a:graphic\b/, (header) =>
    header.replace(/<wp:positionH\b[^>]*>[\s\S]*?<\/wp:positionH>/, (position) =>
      position.includes('<wp:posOffset')
        ? position
        : position.replace(
            /<wp:align>[^<]*<\/wp:align>/,
            `<wp:align>${wrap.slice('square-'.length)}</wp:align>`,
          ),
    ),
  )
  return wrapped.slice(0, selected.from) + next + wrapped.slice(selected.to)
}
