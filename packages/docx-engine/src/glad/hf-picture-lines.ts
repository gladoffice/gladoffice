// SPDX-License-Identifier: Apache-2.0
// Header and footer paragraphs that hold only pictures, read as lines of the strip
// (docs/spec/docs-shared-agent.md, Pictures).
import { blockLinkFields, breakBlockLinkField } from '../link-fields'
import type { HfParagraph, Run } from '../types'
import { childrenOf, findChild, findChildren, serializeXNode, type XNode } from '../xml-utils'
import { hfDrawingImage } from './drawing-images'
import { isHiddenDrawing } from './hidden-drawings'

/** [start, end) of every outermost `tag` element (nested ones inside it included) */
function outerRanges(xml: string, tag: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'g')
  let depth = 0
  let start = 0
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[0].startsWith('</')) {
      if (depth > 0 && --depth === 0) out.push([start, m.index + m[0].length])
    } else {
      if (depth === 0) start = m.index
      depth++
    }
  }
  return out
}

/** what a picture-only line may hold besides its inline pictures (docs-shared-agent.md, Pictures) */
const PICTURE_LINE_REST =
  /<\/?w:(?:p|r|proofErr|bookmarkStart|bookmarkEnd|permStart|permEnd|lastRenderedPageBreak)(?:\s[^>]*)?\/?>/g

/** a floating picture the strip's editor can draw: placed by an offset from its paragraph (only
 *  wp:positionV of an anchor names that base) */
const isParagraphAnchor = (d: string) => /relativeFrom="paragraph">\s*<wp:posOffset>/.test(d)

/**
 * A header/footer paragraph that holds only DrawingML pictures, in line or floating from the
 * paragraph: no text, tab, field, revision, shape or VML picture. The strip model takes it as
 * a line with its pictures as runs and `anchors`; the save writes it back from the model
 * (patch.ts) and the part's picture list leaves it out (`hfImages`).
 */
function isHfPictureLine(pXml: string): boolean {
  const drawings = pXml.match(/<w:drawing[\s>][\s\S]*?<\/w:drawing>/g) ?? []
  // a frame (w:framePr) is placed on the page, not in the line flow
  if (drawings.length === 0 || /<w:framePr[\s/>]/.test(pXml)) return false
  for (const d of drawings) {
    if (!(/<wp:inline[\s>]/.test(d) || isParagraphAnchor(d))) return false
    if (!/<a:blip[\s>]/.test(d) || isHiddenDrawing(d)) return false
    if (/<(?:wps|wpg|wpc|c|dgm|mc):/.test(d)) return false
  }
  const rest = pXml
    .replace(/<w:drawing[\s>][\s\S]*?<\/w:drawing>/g, '')
    .replace(/<w:pPr[\s>][\s\S]*?<\/w:pPr>|<w:pPr\/>/g, '')
    .replace(/<w:rPr[\s>][\s\S]*?<\/w:rPr>|<w:rPr\/>/g, '')
    .replace(PICTURE_LINE_REST, '')
  return rest.trim() === ''
}

/** the part's picture-only paragraphs that are its own children: hfParagraphs takes only those
 *  as lines, so one inside a table (`tables`), text box, content control or revision wrapper
 *  stays a part picture */
export function hfPictureLineRanges(
  xml: string,
  tables: Array<[number, number]>,
): Array<[number, number]> {
  const inside = [
    ...tables,
    ...[
      'w:txbxContent',
      'w:sdt',
      'w:customXml',
      'w:ins',
      'w:del',
      'w:moveTo',
      'w:moveFrom',
    ].flatMap((tag) => outerRanges(xml, tag)),
  ]
  const out: Array<[number, number]> = []
  for (const m of xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)) {
    const at = m.index!
    if (inside.some(([s, e]) => at > s && at < e)) continue
    // hfParagraphs sees only the cached results. Keep the range in the original XML.
    let line = m[0]
    for (const { index } of blockLinkFields(line).reverse())
      line = breakBlockLinkField(line, index)!
    if (isHfPictureLine(line)) out.push([at, at + m[0].length])
  }
  return out
}

/** a picture line's floating picture (`HfParagraph.anchors`) */
export const isAnchorRun = (r: Run): boolean => /<wp:anchor[\s>]/.test(r.image?.xml ?? '')

/** a picture-only line's runs: every drawing kept with its XML (saved back as it was), its
 *  picture shown when the media resolved */
function pictureRuns(pNode: XNode, media?: ReadonlyMap<string, string>): Run[] {
  const runs: Run[] = []
  for (const r of findChildren(pNode, 'w:r')) {
    const rPr = findChild(r, 'w:rPr')
    for (const drawing of findChildren(r, 'w:drawing')) {
      const xml = serializeXNode(drawing)
      const rId = /<a:blip[^>]*r:(?:embed|link)\s*=\s*["']([^"']+)["']/.exec(xml)?.[1]
      const dataUrl = (rId && media?.get(rId)) || ''
      const { widthPx, heightPx, crop } = hfDrawingImage(xml, dataUrl)
      runs.push({
        text: '',
        ...(rPr ? { rawRPr: serializeXNode(rPr) } : {}),
        image: {
          dataUrl,
          xml,
          ...(widthPx !== undefined ? { widthPx } : {}),
          ...(heightPx !== undefined ? { heightPx } : {}),
          ...(crop ? { crop } : {}),
        },
      })
    }
  }
  return runs
}

/** the part's own paragraph `pNode` as a picture-only line, null when it is not one */
export function hfPictureLine(
  root: XNode,
  pNode: XNode,
  media?: ReadonlyMap<string, string>,
): Pick<HfParagraph, 'runs' | 'anchors'> | null {
  if (!childrenOf(root).includes(pNode) || !isHfPictureLine(serializeXNode(pNode))) return null
  const all = pictureRuns(pNode, media)
  const anchors = all.filter(isAnchorRun)
  return {
    runs: all.filter((r) => !isAnchorRun(r)),
    ...(anchors.length ? { anchors } : {}),
  }
}
