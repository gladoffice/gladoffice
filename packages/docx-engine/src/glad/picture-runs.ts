// SPDX-License-Identifier: Apache-2.0
// Edits of one picture among several of its paragraph, and of VML pictures
// (docs/spec/docs-source-roundtrip.md).
import { splitXmlChildren } from '../generate'
import { topLevelDrawings } from '../parse-drawing-geometry'
import { isHiddenDrawing } from './hidden-drawings'

export const RUN_PICTURES = new Set(['w:drawing', 'w:pict', 'w:object', 'mc:AlternateContent'])

/**
 * `edit` applied to the run holding the picture `rId` (the one the editor opened). Without an
 * id: to the run of the first picture the reader draws when a hidden drawing or a fallback
 * comes before it, else to the whole paragraph, whose first picture is then the one opened.
 */
export function onPicture(xml: string, rId: string | undefined, edit: (xml: string) => string) {
  // the reader opens only VML pictures by id (parse.ts), so a DrawingML picture reusing the
  // relationship is never the one opened
  const named = new RegExp(`<v:imagedata\\b[^>]*\\br:id\\s*=\\s*["']${rId}["']`)
  // the reader never opens a fallback or a hidden drawing (parse.ts, detect), so one naming
  // the same image is not the picture (blanked in place, so positions still hold)
  let seen = xml.replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, (f) => ' '.repeat(f.length))
  for (const drawing of seen.includes('hidden="') ? topLevelDrawings(seen) : [])
    if (isHiddenDrawing(drawing)) seen = seen.replace(drawing, () => ' '.repeat(drawing.length))
  // without an id the reader opened the first `a:blip` it draws (parse.ts, extractImage): when
  // a hidden or fallback picture comes first, the paragraph's first picture is not it
  const hit = rId ? seen.search(named) : seen === xml ? -1 : seen.search(/<a:blip\b/)
  const at = !rId || hit >= 0 ? hit : xml.search(named)
  const [start, end] = at < 0 ? [-1, -1] : outerRunAt(xml, at)
  if (end < 0) return edit(xml)
  // a run with several pictures: only the one holding `rId` (its fallback inside it)
  const head = /^<w:r\b[^>]*>/.exec(xml.slice(start))![0].length + start
  let from = head
  const pictures = splitXmlChildren(xml.slice(head, end)).flatMap((kid) => {
    const kidAt = xml.indexOf(kid.xml, from)
    from = kidAt + kid.xml.length
    return RUN_PICTURES.has(kid.name) ? [[kidAt, from] as const] : []
  })
  const own = pictures.length > 1 ? pictures.find(([s, e]) => s <= at && at < e) : undefined
  const [s, e] = own ?? [start, end]
  return xml.slice(0, s) + edit(xml.slice(s, e)) + xml.slice(e)
}

// the paragraph-level run around `at` (start of `<w:r`, start of its `</w:r>`): a text box in
// that run holds runs of its own, so the nearest `<w:r>` before `at` need not be it
function outerRunAt(xml: string, at: number): [number, number] {
  let depth = 0
  let start = -1
  for (const m of xml.matchAll(/<w:r(?=[\s>/])[^>]*?(\/?)>|<\/w:r>/g)) {
    if (m[0] === '</w:r>') {
      if (--depth === 0 && start <= at && at < m.index) return [start, m.index]
    } else if (!m[1] && depth++ === 0) start = m.index
  }
  return [-1, -1]
}

/**
 * A VML picture keeps its size in its shape's style: a VML-only picture's, or the mc:Fallback
 * beside the drawing whose wp:extent was resized (older Word draws that one), never another
 * picture's VML in the same paragraph.
 */
export function resizeVmlPicture(xml: string, widthPx: number, heightPx: number): string {
  let [from, to] = [0, xml.length]
  const extent = xml.search(/<wp:extent\b/)
  if (extent >= 0) {
    const choiceEnd = xml.indexOf('</mc:Choice>', extent)
    const fallback =
      choiceEnd < 0 || xml.slice(extent, choiceEnd).includes('</w:r>')
        ? null
        : /^<\/mc:Choice>\s*<mc:Fallback\b[^>]*>/.exec(xml.slice(choiceEnd))
    if (!fallback) return xml
    from = choiceEnd + fallback[0].length
    to = xml.indexOf('</mc:Fallback>', from)
    if (to < 0) return xml
  }
  const pt = (px: number) => `${Math.round(px * 75) / 100}pt`
  // the v:shape (or v:rect) holding the picture's v:imagedata
  const range = xml.slice(from, to)
  const data = range.search(/<v:imagedata\b/)
  const shape = [
    ...range
      .slice(0, data < 0 ? range.length : data)
      .matchAll(/(<v:(?:shape|rect)\b[^>]*\bstyle=")([^"]*)/g),
  ].at(-1)
  if (!shape) return xml
  const at = from + shape.index + shape[1].length
  const style = shape[2]
    .replace(/(^|;)\s*width:[^;]*/, (_, sep) => `${sep}width:${pt(widthPx)}`)
    .replace(/(^|;)\s*height:[^;]*/, (_, sep) => `${sep}height:${pt(heightPx)}`)
  return xml.slice(0, at) + style + xml.slice(at + shape[2].length)
}

const VML_PICTURE = /<v:imagedata\b[^>]*\br:id\s*=\s*["'][^>]*>/

// v:imagedata holds the VML picture's bytes and crop; the first one with an r:id in [from, to)
function retargetVmlImage(xml: string, from: number, to: number, rId: string): string {
  const tag = VML_PICTURE.exec(xml.slice(from, to))
  if (!tag) return xml
  const at = from + tag.index
  const next = tag[0]
    // r:pict is a second copy of the old picture
    .replace(/\s(?:r:id|r:pict|crop(?:top|bottom|left|right))\s*=\s*(?:"[^"]*"|'[^']*')/g, '')
    .replace(/^<v:imagedata\b/, () => `<v:imagedata r:id="${rId}"`)
  return xml.slice(0, at) + next + xml.slice(at + tag[0].length)
}

/**
 * The other places that hold a picture given new bytes: a VML picture (alone, or the
 * mc:Fallback beside the drawing, in the same run) names the new ones too, and the image layer
 * of Word's artistic effects goes, else the old uncropped bytes would stay in the file.
 */
export function withoutOldPicture(xml: string, rId: string): string {
  const blip = xml.search(/<a:blip\b/)
  const runEnd = blip < 0 ? -1 : xml.indexOf('</w:r>', blip)
  return retargetVmlImage(xml, Math.max(0, blip), runEnd < 0 ? xml.length : runEnd, rId).replace(
    /<a:ext\b[^>]*>\s*<\w+:imgProps\b[\s\S]*?<\/a:ext>/,
    '',
  )
}
