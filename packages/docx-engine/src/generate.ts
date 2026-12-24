// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { setMarkRevisions } from './block-revision-xml'
import { sdtCheckboxGlyphs, sdtCheckboxIsChecked, syncSdtCheckbox } from './checkbox-control'
import type {
  CellMargins,
  CharIndents,
  GeneratedBlock,
  ImageWrap,
  InlineSdt,
  ParaFormat,
  ParaFrame,
  Run,
  TabStop,
  TableCell,
  TableModel,
} from './types'
import { CITATION_FIELD_RE } from './citation-fields'
import { convertibleHyperlink, rawPPrOf, SIMPLE_INLINE_FIELD_RE } from './parse-props'
import { decodeEntities } from './parse-xml-text'
import { isHiddenDrawing } from './hidden-drawings'
import { topLevelDrawings } from './parse-drawing-geometry'
import { escapeXmlAttr, escapeXmlText } from './xml-utils'

export interface GenerateContext {
  /** heading level -> styleId existing in the original styles.xml */
  headingStyleIds: Map<number, string>
  /** styleId for list paragraphs, if present in the original doc */
  listParagraphStyleId?: string
  /** allocate a new relationship id for a hyperlink target; returns rId */
  allocateHyperlinkRel: (href: string) => string
  /**
   * Mint the w:bookmarkStart/@w:id for a bookmark name. w:id must be unique in
   * the part, so a caller writing into an existing document supplies an
   * allocator seeded above that part's highest id. Without one (a fragment
   * rendered outside any document) ids come from a process counter, which
   * keeps them unique among themselves but is not coordinated with a part.
   */
  allocateBookmarkId?: (name: string) => number
}

const EMU_PER_PX = 9525
const EMU_PER_PT = 12700

export interface ImagePatch {
  /** new display size in CSS px; rewrites wp:extent and pic a:ext */
  widthPx?: number
  heightPx?: number
  /** paragraph alignment; null/'left' removes w:jc, undefined keeps as-is */
  align?: 'left' | 'center' | 'right' | null
  /**
   * New horizontal/vertical posOffset (in EMU) for floating images. Rewrites
   * the <wp:posOffset> inside wp:positionH / wp:positionV.
   * Ignored when the anchor uses <wp:align> instead of <wp:posOffset>.
   */
  posOffsetX?: number
  posOffsetY?: number
  /** rotation in degrees clockwise; 0 removes the rot attribute; undefined keeps */
  rotDeg?: number
  /** mirror flips; false removes the attribute; undefined keeps */
  flipH?: boolean
  flipV?: boolean
}

export const RUN_PICTURES = new Set(['w:drawing', 'w:pict', 'w:object', 'mc:AlternateContent'])
// a block content control with nothing in it (its properties stop at their own end)
export const EMPTY_SDT =
  /<w:sdt(?:\s[^>]*)?>\s*<w:sdtPr\b(?:(?!<\/w:sdtPr>)[\s\S])*<\/w:sdtPr>\s*(?:<w:sdtEndPr\s*\/>|<w:sdtEndPr>(?:(?!<\/w:sdtEndPr>)[\s\S])*<\/w:sdtEndPr>)?\s*<w:sdtContent>\s*<\/w:sdtContent>\s*<\/w:sdt>/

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
    if (isHiddenDrawing(drawing)) seen = seen.replace(drawing, ' '.repeat(drawing.length))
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
function resizeVmlPicture(xml: string, widthPx: number, heightPx: number): string {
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
    .replace(/(^|;)\s*width:[^;]*/, `$1width:${pt(widthPx)}`)
    .replace(/(^|;)\s*height:[^;]*/, `$1height:${pt(heightPx)}`)
  return xml.slice(0, at) + style + xml.slice(at + shape[2].length)
}

/**
 * Rewrite the display size (wp:extent + a:xfrm a:ext) and/or paragraph
 * alignment (w:jc) of an image paragraph, leaving everything else untouched.
 */
export function patchImageParagraphXml(xml: string, patch: ImagePatch): string {
  let out = xml
  if (patch.rotDeg !== undefined || patch.flipH !== undefined || patch.flipV !== undefined) {
    // rotation/flip live on the pic's own xfrm, not an anchored textbox sibling's
    out = out.replace(/(<pic:spPr[^>]*>[\s\S]*?)<a:xfrm([^>]*)>/, (_whole, prefix, attrs) => {
      let a = attrs as string
      const setAttr = (name: string, value: string | null) => {
        a = a.replace(new RegExp(`\\s*\\b${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`), '')
        if (value != null) a += ` ${name}="${value}"`
      }
      if (patch.rotDeg !== undefined && Number.isFinite(patch.rotDeg)) {
        const norm = ((Math.round(patch.rotDeg) % 360) + 360) % 360
        setAttr('rot', norm ? String(norm * 60000) : null)
      }
      if (patch.flipH !== undefined) setAttr('flipH', patch.flipH ? '1' : null)
      if (patch.flipV !== undefined) setAttr('flipV', patch.flipV ? '1' : null)
      return `${prefix}<a:xfrm${a}>`
    })
  }
  if (patch.widthPx && patch.heightPx) {
    // Non-finite dimensions must not land in the XML verbatim (cx="Infinity"
    // is schema-invalid); skip the resize and keep the original extents.
    const toEmu = (px: number): number | null =>
      Number.isFinite(px) ? Math.max(1, Math.round(px * EMU_PER_PX)) : null
    const cx = toEmu(patch.widthPx)
    const cy = toEmu(patch.heightPx)
    if (cx !== null && cy !== null) {
      const resize = (tag: string) =>
        tag.replace(/cx="\d+"/, `cx="${cx}"`).replace(/cy="\d+"/, `cy="${cy}"`)
      out = out.replace(/<wp:extent[^>]*\/?>/, resize)
      out = out.replace(/<a:ext[^>]*\/>/, resize)
      out = resizeVmlPicture(out, patch.widthPx, patch.heightPx)
    }
  }
  // Word lays the drawing out against the unrotated wp:extent plus
  // wp:effectExtent: a 90°/270° turn of a non-square picture needs the extra
  // bounding-box space recorded there or Word crops / misplaces it. Recompute
  // only when rotation changes, or the size changes while a rotation is in
  // effect — flips leave the bounding box alone. Word's own shadow/glow
  // padding is often one-sided: each side keeps what is left after the old
  // turn's room comes off, plus the new turn's room (docs-picture-tab-ui.md).
  {
    const turnRoom = (xml: string): [number, number] | null => {
      const rotM = /<pic:spPr[^>]*>[\s\S]*?<a:xfrm[^>]*?\brot="(-?\d+)"/.exec(xml)
      const extM = /<wp:extent[^>]*?\bcx="(\d+)"[^>]*?\bcy="(\d+)"/.exec(xml)
      if (!extM) return null
      const rad = (((rotM ? Number(rotM[1]) : 0) / 60000) * Math.PI) / 180
      const cx = Number(extM[1])
      const cy = Number(extM[2])
      const bw = Math.abs(cx * Math.cos(rad)) + Math.abs(cy * Math.sin(rad))
      const bh = Math.abs(cx * Math.sin(rad)) + Math.abs(cy * Math.cos(rad))
      return [Math.max(0, Math.round((bw - cx) / 2)), Math.max(0, Math.round((bh - cy) / 2))]
    }
    const rotated = /<pic:spPr[^>]*>[\s\S]*?<a:xfrm[^>]*?\brot="/.test(out)
    const touchRot = patch.rotDeg !== undefined
    const touchSize = !!(patch.widthPx && patch.heightPx)
    const room = turnRoom(out)
    if (room && (touchRot || (touchSize && rotated))) {
      const [oldX, oldY] = turnRoom(xml) ?? [0, 0]
      const eeM = /<wp:effectExtent\b([^>]*)\/>/.exec(out)
      const side = (name: string, old: number, now: number) => {
        const v = eeM && new RegExp(`\\b${name}="(-?\\d+)"`).exec(eeM[1])
        return Math.max(0, (v ? Number(v[1]) : 0) - old) + now
      }
      const ee =
        `<wp:effectExtent l="${side('l', oldX, room[0])}" t="${side('t', oldY, room[1])}"` +
        ` r="${side('r', oldX, room[0])}" b="${side('b', oldY, room[1])}"/>`
      if (eeM) out = out.replace(eeM[0], ee)
      else out = out.replace(/(<wp:extent\b[^>]*\/?>)/, `$1${ee}`)
    }
  }
  if (patch.align !== undefined) {
    const open = /<w:p(?:\s[^>]*)?>/.exec(out)
    if (open) {
      const pPr = rawPPrOf(out.slice(open.index)) ?? ''
      const at = pPr ? out.indexOf(pPr, open.index) : open.index + open[0].length
      const jc = pPrWithJc(pPr, patch.align === 'left' ? null : patch.align)
      out = out.slice(0, at) + jc + out.slice(at + pPr.length)
    }
  }
  // Rewrite posOffset values inside positionH / positionV (surgical). Non-finite
  // offsets would land verbatim (posOffset>NaN<) — skip and keep the original.
  const finiteOffset = (v: number): number | null => (Number.isFinite(v) ? Math.round(v) : null)
  if (patch.posOffsetX !== undefined) {
    const x = finiteOffset(patch.posOffsetX)
    if (x !== null) {
      out = out.replace(
        /(<wp:positionH[^>]*>[\s\S]*?)<wp:posOffset>-?\d+<\/wp:posOffset>([\s\S]*?<\/wp:positionH>)/,
        `$1<wp:posOffset>${x}</wp:posOffset>$2`,
      )
    }
  }
  if (patch.posOffsetY !== undefined) {
    const y = finiteOffset(patch.posOffsetY)
    if (y !== null) {
      out = out.replace(
        /(<wp:positionV[^>]*>[\s\S]*?)<wp:posOffset>-?\d+<\/wp:posOffset>([\s\S]*?<\/wp:positionV>)/,
        `$1<wp:posOffset>${y}</wp:posOffset>$2`,
      )
    }
  }
  return out
}

const WRAP_ELEMENT_RE =
  /<wp:wrapNone\s*\/>|<wp:wrapSquare[^>]*\/>|<wp:wrapTight[^>]*\/>|<wp:wrapThrough[^>]*\/>|<wp:wrapTopAndBottom\s*\/>|<wp:wrapSquare[\s\S]*?<\/wp:wrapSquare>|<wp:wrapTight[\s\S]*?<\/wp:wrapTight>|<wp:wrapThrough[\s\S]*?<\/wp:wrapThrough>|<wp:wrapTopAndBottom[\s\S]*?<\/wp:wrapTopAndBottom>/g

/**
 * Re-encode ONLY the stacking rank of an existing wp:anchor as Word's
 * base + rank relativeHeight. Everything else — position basis (relativeFrom),
 * wrap element, distances — keeps its original bytes, so a picture never
 * shifts from a pure reorder (or from the save-time harmonization of wild
 * producer values). No-op on inline images (no wp:anchor).
 */
export function applyImageZOrder(xml: string, zOrder?: number): string {
  return xml.replace(/(<wp:anchor[^>]*?relativeHeight=")\d+(")/, `$1${251658240 + (zOrder ?? 0)}$2`)
}

/**
 * Switch an image paragraph between inline (in line with text, wrap = null) and floating
 * (wp:anchor with the given wrap mode). Position/wrap elements are rebuilt;
 * extent, docPr and the pic graphic stay untouched.
 *
 * When `posOffset` is provided, the anchor's positionH/V use numeric
 * `<wp:posOffset>` instead of `<wp:align>`, enabling free-position drag.
 */
export function applyImageWrap(
  xml: string,
  wrap: ImageWrap | null,
  posOffset?: { x: number; y: number; relativeTo?: 'page' | 'margin' },
  marginAlign?: { h: 'left' | 'center' | 'right'; v: 'top' | 'center' | 'bottom' },
  zOrder?: number,
): string {
  const hasAnchor = /<wp:anchor[\s>]/.test(xml)
  // Original wrapTight/wrapThrough bytes (including wp:wrapPolygon) — reused as a whole
  // when the target is still the same wrap kind
  const existingWrap = xml.match(WRAP_ELEMENT_RE)?.[0]
  let out = xml
    .replace(/<wp:simplePos[^>]*\/>/, '')
    .replace(/<wp:positionH[\s\S]*?<\/wp:positionH>/, '')
    .replace(/<wp:positionV[\s\S]*?<\/wp:positionV>/, '')
    .replace(WRAP_ELEMENT_RE, '')

  if (!wrap) {
    if (!hasAnchor) return xml
    out = out.replace(/<wp:anchor[^>]*>/, '<wp:inline distT="0" distB="0" distL="0" distR="0">')
    return out.replace(/<\/wp:anchor>/, '</wp:inline>')
  }

  const behind = wrap === 'behind' ? '1' : '0'
  const isSide =
    wrap === 'square-left' ||
    wrap === 'square-right' ||
    wrap === 'tight-left' ||
    wrap === 'tight-right' ||
    wrap === 'through-left' ||
    wrap === 'through-right'
  let position: string
  if (posOffset !== undefined) {
    const relH = posOffset.relativeTo ?? 'column'
    const relV = posOffset.relativeTo ?? 'paragraph'
    position =
      '<wp:simplePos x="0" y="0"/>' +
      `<wp:positionH relativeFrom="${relH}"><wp:posOffset>${Math.round(posOffset.x)}</wp:posOffset></wp:positionH>` +
      `<wp:positionV relativeFrom="${relV}"><wp:posOffset>${Math.round(posOffset.y)}</wp:posOffset></wp:positionV>`
  } else if (marginAlign !== undefined) {
    position =
      '<wp:simplePos x="0" y="0"/>' +
      `<wp:positionH relativeFrom="margin"><wp:align>${marginAlign.h}</wp:align></wp:positionH>` +
      `<wp:positionV relativeFrom="margin"><wp:align>${marginAlign.v}</wp:align></wp:positionV>`
  } else {
    const hAlign = wrap.endsWith('-right') ? 'right' : wrap === 'topBottom' ? 'center' : 'left'
    position =
      '<wp:simplePos x="0" y="0"/>' +
      `<wp:positionH relativeFrom="column"><wp:align>${hAlign}</wp:align></wp:positionH>` +
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
  }
  const keepKind = wrap.startsWith('tight-')
    ? 'wp:wrapTight'
    : wrap.startsWith('through-')
      ? 'wp:wrapThrough'
      : null
  const wrapElement =
    keepKind && existingWrap?.startsWith(`<${keepKind}`)
      ? existingWrap
      : isSide
        ? '<wp:wrapSquare wrapText="bothSides"/>'
        : wrap === 'topBottom'
          ? '<wp:wrapTopAndBottom/>'
          : '<wp:wrapNone/>'
  const anchorOpen =
    `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0"` +
    ` relativeHeight="${251658240 + (zOrder ?? 0)}" behindDoc="${behind}" locked="0" layoutInCell="1" allowOverlap="1">`
  if (hasAnchor) {
    out = out.replace(/<wp:anchor[^>]*>/, anchorOpen)
  } else {
    out = out.replace(/<wp:inline[^>]*>/, anchorOpen).replace(/<\/wp:inline>/, '</wp:anchor>')
  }
  out = out.replace(/(<wp:anchor[^>]*>)/, `$1${position}`)
  // wrap element sits between extent/effectExtent and docPr in CT_Anchor order
  if (/<wp:docPr/.test(out)) return out.replace(/<wp:docPr/, `${wrapElement}<wp:docPr`)
  return out.replace(/<a:graphic[\s>]/, (m) => `${wrapElement}${m}`)
}

/** The box drawings (wps shapes/textboxes) in a paragraph, in document order — same walk patchShapeStyles uses. */
function boxDrawingSegments(paragraphXml: string): Array<{ start: number; end: number }> {
  return xmlSegments(paragraphXml, 'w:drawing', 0, paragraphXml.length).filter((seg) =>
    isBoxDrawing(paragraphXml.slice(seg.start, seg.end)),
  )
}

/** How a caller addresses one shape drawing: by its wps:cNvPr id when known, else by box ordinal. */
export interface ShapeDrawingLocation {
  /** wps:cNvPr id of the owning shape (parsed boxes carry it) */
  shapeId?: string
  /** fallback ordinal among box drawings (generated shapes have no id) */
  boxIndex: number
}

function shapeDrawingSegment(
  paragraphXml: string,
  location: ShapeDrawingLocation,
): { start: number; end: number } | null {
  if (location.shapeId) {
    // an id was given: never fall back to a different drawing
    const found = xmlSegments(paragraphXml, 'w:drawing', 0, paragraphXml.length).find(
      (seg) =>
        /<wps:cNvPr\b[^>]*\bid="([^"]+)"/.exec(paragraphXml.slice(seg.start, seg.end))?.[1] ===
        location.shapeId,
    )
    return found ?? null
  }
  return boxDrawingSegments(paragraphXml)[location.boxIndex] ?? null
}

/** Re-encode the rank of the drawing's own wp:anchor tag, never a nested drawing's. */
function setAnchorRank(drawingXml: string, zOrder: number): string {
  return drawingXml.replace(/<wp:anchor[^>]*>/, (tag) =>
    tag.replace(/relativeHeight="\d+"/, `relativeHeight="${251658240 + zOrder}"`),
  )
}

/**
 * Re-encode ONLY the stacking rank of one shape drawing as Word's base + rank
 * relativeHeight. Everything else keeps its bytes, like applyImageZOrder.
 */
export function applyShapeZOrderAt(
  paragraphXml: string,
  location: ShapeDrawingLocation,
  zOrder: number,
): string {
  const seg = shapeDrawingSegment(paragraphXml, location)
  if (!seg) return paragraphXml
  const next = setAnchorRank(paragraphXml.slice(seg.start, seg.end), zOrder)
  return paragraphXml.slice(0, seg.start) + next + paragraphXml.slice(seg.end)
}

/**
 * Switch one shape drawing's wrap mode in place, preserving its positionH/V
 * bytes: only the anchor attributes, the wrap element and (when given)
 * relativeHeight change. `wrap === null` converts the anchor to inline.
 */
export function applyShapeWrapAt(
  paragraphXml: string,
  location: ShapeDrawingLocation,
  wrap: ImageWrap | null,
  zOrder?: number,
): string {
  const seg = shapeDrawingSegment(paragraphXml, location)
  if (!seg) return paragraphXml
  const drawing = paragraphXml.slice(seg.start, seg.end)
  const hasAnchor = /<wp:anchor[\s>]/.test(drawing)
  let next: string
  if (wrap === null) {
    if (!hasAnchor) return paragraphXml
    next = drawing
      .replace(/<wp:simplePos[^>]*\/>/, '')
      .replace(/<wp:positionH[\s\S]*?<\/wp:positionH>/, '')
      .replace(/<wp:positionV[\s\S]*?<\/wp:positionV>/, '')
      .replace(WRAP_ELEMENT_RE, '')
      .replace(/<wp:anchor[^>]*>/, '<wp:inline distT="0" distB="0" distL="0" distR="0">')
      .replace(/<\/wp:anchor>/, '</wp:inline>')
  } else if (!hasAnchor) {
    next = applyImageWrap(drawing, wrap, undefined, undefined, zOrder)
  } else {
    const behind = wrap === 'behind' ? '1' : '0'
    const wrapElement =
      wrap === 'front' || wrap === 'behind'
        ? '<wp:wrapNone/>'
        : wrap === 'topBottom'
          ? '<wp:wrapTopAndBottom/>'
          : '<wp:wrapSquare wrapText="bothSides"/>'
    next = drawing
      .replace(WRAP_ELEMENT_RE, '')
      .replace(/<wp:anchor[^>]*>/, (tag) =>
        tag.includes('behindDoc=')
          ? tag.replace(/behindDoc="[^"]*"/, `behindDoc="${behind}"`)
          : tag.replace(/<wp:anchor/, `<wp:anchor behindDoc="${behind}"`),
      )
    if (zOrder !== undefined) next = setAnchorRank(next, zOrder)
    next = /<wp:docPr/.test(next)
      ? next.replace(/<wp:docPr/, `${wrapElement}<wp:docPr`)
      : next.replace(/<a:graphic[\s>]/, (m) => `${wrapElement}${m}`)
  }
  return paragraphXml.slice(0, seg.start) + next + paragraphXml.slice(seg.end)
}

// ---- protected field / formula token patching ----

interface XmlTextNode {
  start: number
  end: number
  open: string
  close: string
  text: string
}

function decodeXmlText(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number(dec)
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
        return _m
      return String.fromCodePoint(cp)
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = parseInt(hex, 16)
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
        return _m
      return String.fromCodePoint(cp)
    })
    .replace(/&amp;/g, '&')
}

function textNodes(xml: string, tag: 'w:t' | 'm:t'): XmlTextNode[] {
  const nodes: XmlTextNode[] = []
  // Paired text nodes: <w:t>text</w:t> (may carry xml:space)
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'g')
  let match: RegExpExecArray | null
  while ((match = re.exec(xml)) !== null) {
    const openEnd = match[0].indexOf('>') + 1
    const closeStart = match[0].lastIndexOf(`</${tag}>`)
    nodes.push({
      start: match.index,
      end: match.index + match[0].length,
      open: match[0].slice(0, openEnd),
      close: match[0].slice(closeStart),
      text: decodeXmlText(match[1]),
    })
  }
  // Self-closing empty <w:t/> (Word emits these for empty runs). Only for w:t:
  // mathTokensOf tokenizes paired <m:t> only, so counting <m:t/> here would
  // desync patchMathTokens' length check against the tokens it was given.
  if (tag === 'w:t') {
    const selfRe = /<w:t(?:\s[^>]*)?\/>/g
    while ((match = selfRe.exec(xml)) !== null) {
      nodes.push({
        start: match.index,
        end: match.index + match[0].length,
        open: match[0],
        close: '',
        text: '',
      })
    }
    nodes.sort((a, b) => a.start - b.start)
  }
  return nodes
}

function distributeText(value: string, nodes: XmlTextNode[]): string[] {
  if (nodes.length === 0) return []
  const parts: string[] = []
  let cursor = 0
  for (let i = 0; i < nodes.length; i++) {
    if (i === nodes.length - 1) {
      parts.push(value.slice(cursor))
      break
    }
    const length = nodes[i].text.length
    parts.push(value.slice(cursor, cursor + length))
    cursor += length
  }
  return parts
}

function replaceTextNodes(
  xml: string,
  replacements: ReadonlyArray<{ node: XmlTextNode; text: string }>,
): string {
  let out = xml
  for (const { node, text } of [...replacements].sort((a, b) => b.node.start - a.node.start)) {
    // wtText drops edge whitespace without xml:space="preserve": pin it when
    // the replacement introduces leading/trailing whitespace. Word trims more
    // than just tab/space (NBSP, zero-width, line breaks, CJK spaces).
    const hasEdgeWs =
      text.length > 0 &&
      (/^\s|\s$/.test(text) || text.startsWith('\u200B') || text.endsWith('\u200B'))
    const open =
      /xml:space\s*=/.test(node.open) || !hasEdgeWs
        ? node.open
        : node.open.replace(/<w:t(?=[\s>/])/, '<w:t xml:space="preserve"')
    // Self-closing empty run: expand to paired form so the replacement lands
    const close = node.close || `</w:t>`
    const openPaired = node.close ? open : open.replace(/\/>$/, '>')
    const replacement = openPaired + escapeXmlText(text) + close
    out = out.slice(0, node.start) + replacement + out.slice(node.end)
  }
  return out
}

export interface FieldTextPatch {
  left?: string
  right?: string
}

/**
 * Patch only cached visible w:t text in a field paragraph. Field instructions,
 * hyperlinks, tabs, run styling, and field boundaries remain byte-identical.
 */
export function patchFieldParagraphXml(xml: string, patch: FieldTextPatch): string {
  const nodes = textNodes(xml, 'w:t')
  if (nodes.length === 0) return xml
  // run-level tab only (attribute-less CT_Empty) — `<w:tab w:val=…/>` inside
  // w:tabs is a tab-stop definition and must not split the left/right texts.
  // Mirrors fieldDisplayOf: the page number follows the LAST tab, and a short
  // space-free first segment before ≥2 tabs is the outline-number cell (not
  // part of the editable title).
  const tabStarts: number[] = []
  // attribute-less run tab only: spaced (<w:tab />) and paired
  // (<w:tab></w:tab>) variants from non-Word producers count as well.
  const tabRe = /<w:tab\s*\/>|<w:tab>\s*<\/w:tab>/g
  let tabMatch: RegExpExecArray | null
  while ((tabMatch = tabRe.exec(xml)) !== null) tabStarts.push(tabMatch.index)
  const lastTab = tabStarts.length > 0 ? tabStarts[tabStarts.length - 1] : -1
  if (patch.right !== undefined && lastTab === -1) return xml
  let leftFrom = -1
  if (tabStarts.length >= 2) {
    const firstSeg = nodes
      .filter((node) => node.start < tabStarts[0])
      .map((node) => node.text)
      .join('')
      .trim()
    if (/^\S{1,15}$/.test(firstSeg)) leftFrom = tabStarts[0]
  }
  const leftNodes =
    lastTab === -1 ? nodes : nodes.filter((node) => node.start > leftFrom && node.start < lastTab)
  const rightNodes = lastTab === -1 ? [] : nodes.filter((node) => node.start > lastTab)
  if (patch.left !== undefined && leftNodes.length === 0) return xml
  if (patch.right !== undefined && rightNodes.length === 0) return xml

  const replacements: Array<{ node: XmlTextNode; text: string }> = []
  if (patch.left !== undefined) {
    distributeText(patch.left, leftNodes).forEach((text, i) => {
      replacements.push({ node: leftNodes[i], text })
    })
  }
  if (patch.right !== undefined) {
    distributeText(patch.right, rightNodes).forEach((text, i) => {
      replacements.push({ node: rightNodes[i], text })
    })
  }
  return replaceTextNodes(xml, replacements)
}

/**
 * Patch OMML leaf token text without rebuilding its structural math nodes.
 * Token count must stay unchanged so fractions, scripts, matrices, and styling
 * remain exactly as authored by Word.
 */
export function patchMathTokens(xml: string, tokens: readonly string[]): string {
  const nodes = textNodes(xml, 'm:t')
  if (nodes.length === 0 || nodes.length !== tokens.length) return xml
  return replaceTextNodes(
    xml,
    nodes.map((node, i) => ({ node, text: tokens[i] })),
  )
}

// ---- table cell text patching ----

/**
 * The first whole `tag` element, '' without one. A tracked change (w:pPrChange, w:rPrChange,
 * w:tcPrChange, w:tblPrChange, w:trPrChange) nests an older copy of its own parent, whose
 * closing tag must not end the outer element.
 */
export function firstElement(xml: string, tag: string): string {
  const seg = xmlSegments(xml, tag, 0, xml.length)[0]
  return seg ? xml.slice(seg.start, seg.end) : ''
}

/** top-level segments of `tag` between [from, to), depth-aware for nesting */
function xmlSegments(
  xml: string,
  tag: string,
  from: number,
  to: number,
): Array<{ start: number; end: number }> {
  // markup inside an XML comment is not markup: blank comments out, keeping offsets
  if (xml.includes('<!--')) xml = xml.replace(/<!--[\s\S]*?-->/g, (c) => ' '.repeat(c.length))
  const openPrefix = '<' + tag
  const closeTag = '</' + tag + '>'
  const segs: Array<{ start: number; end: number }> = []
  let depth = 0
  let segStart = -1
  let i = from
  while (i < to) {
    const o = xml.indexOf(openPrefix, i)
    const c = xml.indexOf(closeTag, i)
    const hasOpen = o !== -1 && o < to
    const hasClose = c !== -1 && c < to
    // a trailing self-closing element (Word's empty <w:p/>) has no close tag after it
    if (!hasOpen && !hasClose) break
    if (hasOpen && (!hasClose || o < c)) {
      const after = xml.charAt(o + openPrefix.length)
      if (after !== '>' && after !== '/' && !/\s/.test(after)) {
        i = o + openPrefix.length // prefix of a longer tag (w:tr vs w:trPr)
        continue
      }
      const gt = xml.indexOf('>', o)
      if (gt !== -1 && xml.charAt(gt - 1) === '/') {
        if (depth === 0) segs.push({ start: o, end: gt + 1 }) // self-closing
        i = gt + 1
        continue
      }
      if (depth === 0) segStart = o
      depth++
      i = o + openPrefix.length
    } else if (depth === 0) {
      break
    } else {
      depth--
      if (depth === 0) segs.push({ start: segStart, end: c + closeTag.length })
      if (depth < 0) break
      i = c + closeTag.length
    }
  }
  return segs
}

/**
 * The bookmark starts and ends of an original paragraph, as they are (a text box's are the
 * box's), for a rewrite of it: its ids stay, so a bookmark that ends in another paragraph
 * stays paired. A start whose name `keep` refuses goes, with its end here.
 */
export function bookmarkMarkers(pXml: string, keep: (name: string) => boolean = () => true) {
  const own = pXml.replace(TEXTBOX_RE, '')
  const dropped = new Set<string>()
  const names = new Set<string>()
  let starts = ''
  let ends = ''
  for (const [xml, kind] of own.matchAll(/<w:bookmark(Start|End)\b[^>]*\/>/g)) {
    const id = /\bw:id=(["'])(.*?)\1/.exec(xml)?.[2] ?? ''
    if (kind === 'End') {
      if (!dropped.has(id)) ends += xml
      continue
    }
    const name = decodeEntities(/\bw:name=(["'])(.*?)\1/.exec(xml)?.[2] ?? '')
    if (keep(name)) {
      names.add(name)
      starts += xml
    } else dropped.add(id)
  }
  return { starts, ends, names }
}

const TEXTBOX_RE = /<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g
// a reference is a run of its own: only its properties beside it, never past its run's end
export const COMMENT_MARKER_RE =
  /<w:commentRange(Start|End)\b[^>]*?(?:\/>|>\s*<\/w:commentRange(?:Start|End)>)|<w:r\b[^>]*>\s*(?:<w:rPr\b[^>]*\/>|<w:rPr\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<\/w:rPr>)?\s*<w:comment(Reference)\b[^>]*\/>\s*<\/w:r>/g
const FIELD_TOKEN_RE =
  /<w:fldChar\b[^>]*?\bw:fldCharType=["'](begin|separate|end)["'][^>]*>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g
// what the reader turns into a run or a link whatever its result (extractRuns); it drops
// any other field whose result shows nothing
const MODELED_FIELD_RE = /^\s*(?:XE|REF|STYLEREF|FORMCHECKBOX|FORMDROPDOWN|EQ)\b/i
const SHOWN_RE = /<w:t\b[^>]*>[^<]|<w:(?:tab|br|cr|sym|noBreakHyphen|softHyphen|ptab)\b/
const WRAPPER_RE =
  /<(\/?)w:(?:ins|del|hyperlink|smartTag|sdt|customXml|fldSimple|moveFrom|moveTo)(?=[\s>/])[^>]*?(\/?)>/g
const idOf = (xml: string) => /\bw:id=(["'])(.*?)\1/.exec(xml)?.[2] ?? ''

/** `kind:id` of every comment marker of `xml` */
export const commentKeys = (xml: string) =>
  new Set([...xml.matchAll(COMMENT_MARKER_RE)].map((m) => `${m[1] ?? m[2]}:${idOf(m[0])}`))

/** whether the reader turns a field with instruction `instr` into something of its own */
export const modeledField = (instr: string) =>
  MODELED_FIELD_RE.test(instr) ||
  convertibleHyperlink(instr) !== null ||
  SIMPLE_INLINE_FIELD_RE.test(instr) ||
  CITATION_FIELD_RE.test(instr)

/** the outermost complex fields of `xml` the reader drops: an unmodeled instruction whose
 * result shows nothing, not inside or across a revision or link (not ours to move); and the
 * runs of a field begun in an earlier paragraph, which the reader skips: its code and
 * separate (`code`, for the paragraph's start) and its end (with `out`, for its end) */
function droppedFields(xml: string) {
  const wrappers = [...xml.matchAll(WRAPPER_RE)]
  const openAt = (at: number) =>
    wrappers.reduce((n, w) => n + (w.index >= at || w[2] ? 0 : w[1] ? -1 : 1), 0)
  const runStart = (at: number) =>
    Math.max(xml.lastIndexOf('<w:r>', at), xml.lastIndexOf('<w:r ', at))
  let out = ''
  let code = ''
  let closes = ''
  let depth = 0
  let start = 0
  let instr = ''
  for (const m of xml.matchAll(FIELD_TOKEN_RE)) {
    // code, separate or end of a field begun in an earlier paragraph
    const at = depth === 0 ? runStart(m.index) : -1
    const run = at >= 0 && !openAt(at) ? xml.slice(at, xml.indexOf('</w:r>', m.index) + 6) : ''
    if (!m[1]) {
      if (depth === 1) instr += decodeEntities(m[2] ?? '')
      code += run
    } else if (m[1] === 'separate' && depth === 0) {
      code += run
    } else if (m[1] === 'end' && depth === 0) {
      closes += run
    } else if (m[1] === 'begin') {
      if (depth++ > 0) continue
      start = runStart(m.index)
      instr = ''
    } else if (m[1] === 'end' && depth > 0 && --depth === 0) {
      const end = xml.indexOf('</w:r>', m.index) + '</w:r>'.length
      const span = xml.slice(start, end)
      if (
        start >= 0 &&
        !modeledField(instr) &&
        !SHOWN_RE.test(span) &&
        !openAt(start) &&
        !openAt(end)
      )
        out += span
    }
  }
  return { out: out + closes, code }
}

/**
 * What a rewrite of an original paragraph (`original`) does not write of it: the markers of
 * a comment no run of the model holds (`carried`: a range over paragraphs or cells, or around
 * no text) and not written (`written`, commentKeys), and the fields the reader drops. The
 * starts go after the rewrite's properties, the ends at its end (withMarkers).
 */
export function lostMarkers(
  original: string,
  written: ReadonlySet<string>,
  carried: ReadonlySet<string>,
) {
  if (!/<w:comment|<w:fldChar|<w:instrText|<w:sdt[\s>]/.test(original))
    return { starts: '', ends: '' }
  const own = original.replace(TEXTBOX_RE, '')
  let starts = ''
  // a control with nothing in it (or only such controls) holds no run to carry it: it goes to
  // the end of the paragraph, or of the control it was nested in
  const controls: { start: number; end: number; parent?: number }[] = []
  const open: number[] = []
  for (const m of own.matchAll(/<w:sdt[\s>]|<\/w:sdt>/g)) {
    if (m[0] !== '</w:sdt>') {
      controls.push({ start: m.index, end: -1, parent: open.at(-1) })
      open.push(controls.length - 1)
    } else if (open.length) controls[open.pop()!]!.end = m.index + m[0].length
  }
  const xmlOf = (c: (typeof controls)[number]) => own.slice(c.start, c.end)
  const holdsNothing = (c: (typeof controls)[number]) =>
    c.end > 0 &&
    !xmlOf(c)
      .replace(
        /<w:sdtPr>[\s\S]*?<\/w:sdtPr>|<w:sdtEndPr\s*\/>|<w:sdtEndPr>[\s\S]*?<\/w:sdtEndPr>/g,
        '',
      )
      .replace(/<\/?w:sdt(?:Content)?(?:\s[^>]*)?\/?>|\s/g, '')
  let ends = ''
  const nested: { id: string; xml: string }[] = []
  for (const c of controls) {
    const parent = c.parent === undefined ? undefined : controls[c.parent]!
    if (!holdsNothing(c) || (parent && holdsNothing(parent))) continue
    if (!parent) ends += xmlOf(c)
    else {
      const id = /^<w:sdt\b[^>]*>\s*<w:sdtPr>(?:(?!<\/w:sdtPr>)[\s\S])*?<w:id w:val="([^"]*)"/.exec(
        xmlOf(parent),
      )?.[1]
      if (id !== undefined) nested.push({ id, xml: xmlOf(c) })
    }
  }
  for (const m of own.matchAll(COMMENT_MARKER_RE)) {
    const id = idOf(m[0])
    if (carried.has(id) || written.has(`${m[1] ?? m[2]}:${id}`)) continue
    if (m[1] === 'Start') starts += m[0]
    else ends += m[0]
  }
  const fields = droppedFields(own)
  return { starts: fields.code + starts, ends: fields.out + ends, nested }
}

type Markers = { starts: string; ends: string; nested?: { id: string; xml: string }[] }

/**
 * a paragraph with `starts` after its properties, `ends` at its end and each `nested` at the
 * end of its control (by w:id; one whose control is not written goes)
 */
export function withMarkers(pXml: string, { starts, ends, nested }: Markers) {
  for (const { id, xml } of nested ?? []) {
    const at = pXml.indexOf(`<w:id w:val="${id}"/>`)
    const sdt = Math.max(pXml.lastIndexOf('<w:sdt>', at), pXml.lastIndexOf('<w:sdt ', at))
    if (at < 0 || sdt < 0) continue
    let depth = 0
    const tags = /<w:sdt[\s>]|<\/w:sdt>/g
    tags.lastIndex = sdt
    for (let m = tags.exec(pXml); m; m = tags.exec(pXml)) {
      depth += m[0] === '</w:sdt>' ? -1 : 1
      if (depth) continue
      const close = pXml.lastIndexOf('</w:sdtContent>', m.index)
      pXml = pXml.slice(0, close) + xml + pXml.slice(close)
      break
    }
  }
  if (!starts && !ends) return pXml
  // Word's empty paragraph
  if (/^<w:p\b[^>]*\/>$/.test(pXml)) pXml = `${pXml.slice(0, -2)}></w:p>`
  const open = /^<w:p\b[^>]*>/.exec(pXml)?.[0]
  if (!open || !pXml.endsWith('</w:p>')) return pXml
  const pPr = pXml.startsWith('<w:pPr', open.length)
    ? (xmlSegments(pXml, 'w:pPr', open.length, pXml.length)[0]?.end ?? open.length)
    : open.length
  return pXml.slice(0, pPr) + starts + pXml.slice(pPr, -'</w:p>'.length) + ends + '</w:p>'
}

/**
 * Rebuild one cell's paragraphs, keeping tcPr. String entries keep the legacy
 * behavior (first paragraph's pPr / first run's rPr for every paragraph); rich
 * entries regenerate full runs against their own original paragraph's pPr, and
 * null entries keep the original paragraph bytes untouched.
 * Returns null when the cell is too complex to patch safely (nested table).
 */
function patchCellXml(tcXml: string, paras: readonly CellParaPatch[]): string | null {
  // a nested table of the cell (a table inside a text box in the cell is the box's)
  if (/<w:tbl[\s>]/.test(tcXml.replace(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g, '')))
    return null
  const openTag = /^<w:tc(?: [^>]*)?>/.exec(tcXml)?.[0]
  if (!openTag) return null
  const tcPr = firstElement(tcXml, 'w:tcPr')
  const segs = xmlSegments(tcXml, 'w:p', openTag.length, tcXml.length)
  const originals = segs.map((seg) => tcXml.slice(seg.start, seg.end))
  // bookmark and comment markers between the cell's paragraphs (Word puts a start there)
  // open the paragraph after them; those after the last paragraph end it
  const markersIn = (from: number, to: number) =>
    tcXml
      .slice(from, to)
      .match(/<w:(?:bookmark|commentRange)(?:Start|End)\b[^>]*\/>/g)
      ?.join('') ?? ''
  const lead = segs.map((s, i) => markersIn(i ? segs[i - 1]!.end : openTag.length, s.start))
  const tail = markersIn(segs.at(-1)?.end ?? openTag.length, tcXml.length)
  const pPrOf = (pXml: string) => firstElement(pXml, 'w:pPr')
  const firstPPr = pPrOf(originals[0] ?? '')
  const firstRun = /<w:r(?: [^>]*)?>[\s\S]*?<\/w:r>/.exec(originals[0] ?? '')?.[0] ?? ''
  const rPr = firstElement(firstRun, 'w:rPr')
  // picture runs are not part of the text model; carry them over verbatim so a
  // text edit in a cell with an inline image doesn't drop the image
  const drawingRuns = tcXml.includes('<w:drawing')
    ? xmlSegments(tcXml, 'w:r', 0, tcXml.length)
        .map((seg) => tcXml.slice(seg.start, seg.end))
        .filter((r) => r.includes('<w:drawing'))
        .join('')
    : ''
  // The run model re-emits every drawing it resolved media for (run.image.xml),
  // including Word's mc:Choice drawing whose VML w:pict fallback shares the same
  // media relationship. Only drawings the model cannot see (shapes, textboxes,
  // charts, blind pict/object) must ride over. Carried copies keep only the
  // drawing payload children — run-level text belongs to the rich runs, while
  // text nested inside the drawing (textbox content) stays intact.
  const mediaRIds = (xml: string) =>
    [...xml.matchAll(/<(?:a:blip|v:imagedata)\b[^>]*\br:(?:embed|link|id)="([^"]+)"/g)].map(
      (m) => m[1],
    )
  const DRAWING_TAGS = new Set(['mc:AlternateContent', 'w:drawing', 'w:pict', 'w:object'])
  const carriedRunsOf = (pXml: string, emittedMedia: Set<string>) => {
    // a payload is a twin of an emitted image when all its media is already
    // re-emitted and it carries no textbox text of its own
    const isTwin = (payload: string) => {
      const ids = mediaRIds(payload)
      return (
        ids.length > 0 &&
        ids.every((id) => emittedMedia.has(id)) &&
        !/<w:txbxContent[\s>]|<v:textbox[\s>]/.test(payload)
      )
    }
    return xmlSegments(pXml, 'w:r', 0, pXml.length)
      .map((seg) => pXml.slice(seg.start, seg.end))
      .filter((r) => /<wp:anchor[\s>]|<w:pict[\s>]|<w:object[\s>]/.test(r))
      .map((r) => {
        const open = /^<w:r(?:\s[^>]*)?>/.exec(r)?.[0]
        if (!open) return ''
        const kept = splitXmlChildren(r.slice(open.length, r.length - '</w:r>'.length)).filter(
          (c) => DRAWING_TAGS.has(c.name) && !isTwin(c.xml),
        )
        return kept.length > 0 ? `<w:r>${kept.map((c) => c.xml).join('')}</w:r>` : ''
      })
      .join('')
  }
  const aligned = paras.length === originals.length
  // each written paragraph's original: index for index, or the one it was opened as (after
  // Enter, or with others removed or joined to it), the originals in order
  const sources = paras.map((entry, i) =>
    entry && typeof entry === 'object' && entry.source !== undefined
      ? entry.source
      : aligned
        ? i
        : undefined,
  )
  const home = sources.every(
    (s, i) => typeof s === 'number' && s < originals.length && (i ? s >= sources[i - 1]! : s >= 0),
  )
    ? (sources as number[])
    : null
  // the written paragraph that takes an original's markers and drawings: its own first one,
  // else (removed) the one it was joined to, before it or else after it
  const owner = originals.map((_, o) => {
    if (!home) return 0
    const own = home.indexOf(o)
    if (own >= 0) return own
    const before = home.filter((s) => s < o).at(-1)
    return before === undefined ? 0 : home.indexOf(before)
  })
  const written = paras.map((entry, i) => {
    if (entry === null) return originals[i] ?? ''
    if (typeof entry === 'string') {
      const keep = i === 0 ? drawingRuns : ''
      return entry === ''
        ? `<w:p>${firstPPr}${keep}</w:p>`
        : `<w:p>${firstPPr}<w:r>${rPr}${cellRunContentXml(entry)}</w:r>${keep}</w:p>`
    }
    const template = originals[home?.[i] ?? Math.min(i, originals.length - 1)] ?? ''
    const emitted = runsXml(entry.runs, null)
    const emittedMedia = new Set(mediaRIds(emitted))
    const keep = originals
      .map((p, o) => (owner[o] === i ? carriedRunsOf(p, emittedMedia) : ''))
      .join('')
    return `<w:p>${pPrOf(template)}${emitted}${keep}</w:p>`
  })
  const writtenKeys = commentKeys(written.join(''))
  const carried = new Set(
    paras.flatMap((entry) =>
      entry && typeof entry === 'object' ? entry.runs.flatMap((r) => r.commentIds ?? []) : [],
    ),
  )
  // a rewritten paragraph keeps its own bookmarks and what the rewrite lost
  const marks = originals.map((p, i): Markers => {
    if (paras[i] === null) return { starts: '', ends: '' }
    const own = bookmarkMarkers(p)
    const lost = lostMarkers(p, writtenKeys, carried)
    return { ...lost, starts: own.starts + lost.starts, ends: own.ends + lost.ends }
  })
  // a paragraph split from one in a content control: inside a repeating-section item, as
  // Word's own Enter there adds to the item; else after the controls that end with it
  const splitAt = (seg: { start: number; end: number }) => {
    const open: number[] = []
    for (const m of tcXml.slice(0, seg.start).matchAll(/<w:sdt[\s>]|<\/w:sdt>/g))
      if (m[0][1] === '/') open.pop()
      else open.push(m.index)
    const inner = open.at(-1)
    const pr = inner === undefined ? '' : tcXml.slice(inner, tcXml.indexOf('</w:sdtPr>', inner))
    if (pr.includes('<w15:repeatingSectionItem')) return seg.end
    return seg.end + /^(?:\s*<\/w:sdtContent>\s*<\/w:sdt>)*/.exec(tcXml.slice(seg.end))![0].length
  }
  // the new empty paragraphs of Enter at the very start of one in a content control: before
  // the controls that start with it, but inside a repeating-section item
  const startAt = (seg: { start: number }, from: number) => {
    for (let at = seg.start, first = true; ; first = false) {
      const head = tcXml.slice(from, at)
      const content = /<w:sdtContent>\s*$/.exec(head)
      const open = content
        ? Math.max(
            head.lastIndexOf('<w:sdt>', content.index),
            head.lastIndexOf('<w:sdt ', content.index),
          )
        : -1
      if (
        open < 0 ||
        (first && head.slice(open, content!.index).includes('<w15:repeatingSectionItem'))
      )
        return at
      at = from + open
    }
  }
  // the part of an Enter that keeps the original's place: the first not made by Enter at the
  // very start of it
  const keeper = (group: number[]) => {
    const at = group.findIndex((w) => {
      const entry = paras[w]
      return !(entry && typeof entry === 'object' && entry.before)
    })
    return at < 0 ? group.length - 1 : at
  }
  // each original's first paragraph goes back where it was, so what wraps it (a content
  // control) and the markers between paragraphs stay as read
  if (home) {
    let out = ''
    let cursor = 0
    segs.forEach((seg, i) => {
      const group = home.flatMap((s, w) => (s === i ? [w] : []))
      if (!group.length) {
        out += tcXml.slice(cursor, seg.start)
        cursor = seg.end
        return
      }
      const lead = keeper(group)
      const mine = originals.flatMap((_, o) => (owner[o] === group[0] ? [marks[o]!] : []))
      const before = lead ? startAt(seg, cursor) : seg.start
      const at = group.length > lead + 1 ? splitAt(seg) : seg.end
      const text = (ws: number[]) => ws.map((w) => written[w]).join('')
      out +=
        tcXml.slice(cursor, before) +
        text(group.slice(0, lead)) +
        tcXml.slice(before, seg.start) +
        withMarkers(written[group[lead]!]!, {
          starts: mine.map((m) => m.starts).join(''),
          ends: mine.map((m) => m.ends).join(''),
          nested: mine.flatMap((m) => m.nested ?? []),
        }) +
        tcXml.slice(seg.end, at) +
        text(group.slice(lead + 1))
      cursor = at
    })
    out += tcXml.slice(cursor)
    // a control whose only paragraph was removed goes with it
    if (originals.every((_, o) => home.includes(o)) || EMPTY_SDT.test(tcXml)) return out
    for (let prev = ''; prev !== out;) [prev, out] = [out, out.replace(EMPTY_SDT, '')]
    return out
  }
  // with paragraphs added or removed, the first one keeps the markers of every original
  const all = {
    starts: originals.map((_, i) => lead[i] + marks[i]!.starts).join(''),
    ends: marks.map((m) => m.ends).join('') + tail,
    nested: marks.flatMap((m) => m.nested ?? []),
  }
  const none = { starts: '', ends: '' }
  const body = written.map((p, i) => withMarkers(p, i === 0 ? all : none)).join('')
  return openTag + tcPr + body + '</w:tc>'
}

/** cell paragraph texts carry tabs/breaks as control chars (extractRuns encoding);
 *  they must go back as real elements, not literal characters inside w:t */
function cellRunContentXml(text: string): string {
  const CONTROL: Record<string, string> = {
    '\t': '<w:tab/>',
    '\n': '<w:br/>',
    '\f': '<w:br w:type="page"/>',
    '\v': '<w:br w:type="column"/>',
    '\u001e': '<w:br w:type="textWrapping" w:clear="all"/>',
    '\u2011': '<w:noBreakHyphen/>',
    '\u00ad': '<w:softHyphen/>',
  }
  // eslint-disable-next-line no-control-regex
  const parts = text.split(/([\t\n\f\v\u001e\u2011\u00ad])/)
  return parts
    .map((seg) =>
      seg === '' ? '' : (CONTROL[seg] ?? `<w:t xml:space="preserve">${escapeXmlText(seg)}</w:t>`),
    )
    .join('')
}

/** one cell paragraph: control-char text (legacy first-run-rPr rebuild), rich runs, or null = keep the original paragraph bytes */
export type CellParaPatch = string | { runs: Run[]; source?: number; before?: true } | null

/** per-cell patch: paragraph patches, or nested-table cell texts by nested index */
export type CellTextsPatch =
  | readonly CellParaPatch[]
  | {
      /** this cell's own text (optional; rewriting the outer text of a cell containing a nested table is not supported yet) */
      paras?: readonly string[] | null
      /** one cell grid per direct nested table (null = leave that nested table untouched) */
      nested?: ReadonlyArray<ReadonlyArray<
        ReadonlyArray<readonly CellParaPatch[] | null | undefined> | null | undefined
      > | null>
    }

/**
 * Replace cell texts inside a <w:tbl> fragment.
 * `texts[row][cell]` = new paragraph strings for that cell (or a CellTextsPatch
 * carrying nested-table cell texts), or null/undefined to leave the cell
 * untouched. Indexes follow document order of w:tr / w:tc (matching
 * TableModel.rows, which includes vMerge-continue cells).
 */
export function patchTableCellTexts(
  tableXml: string,
  texts: ReadonlyArray<ReadonlyArray<CellTextsPatch | null | undefined> | null | undefined>,
  /** called for a cell that has a patch the cell's XML cannot take */
  onUnpatched?: () => void,
): string {
  const trSegs = xmlSegments(tableXml, 'w:tr', 0, tableXml.length)
  let out = ''
  let cursor = 0
  trSegs.forEach((tr, r) => {
    const rowTexts = texts[r]
    if (!rowTexts) return
    const tcSegs = xmlSegments(tableXml, 'w:tc', tr.start, tr.end)
    tcSegs.forEach((tc, c) => {
      const entry = rowTexts[c]
      if (entry == null) return
      const tcXml = tableXml.slice(tc.start, tc.end)
      const patched = Array.isArray(entry)
        ? patchCellXml(tcXml, entry as CellParaPatch[])
        : patchNestedInCell(tcXml, (entry as { nested?: unknown }).nested as never)
      if (patched === null) {
        onUnpatched?.()
        return
      }
      out += tableXml.slice(cursor, tc.start) + patched
      cursor = tc.end
    })
  })
  return out + tableXml.slice(cursor)
}

/** patch the cell's direct nested tables' cell texts (recursive surgical patch) */
function patchNestedInCell(
  tcXml: string,
  nested:
    | ReadonlyArray<ReadonlyArray<
        ReadonlyArray<readonly CellParaPatch[] | null | undefined> | null | undefined
      > | null>
    | undefined,
): string | null {
  if (!nested || nested.length === 0) return null
  const openTag = /^<w:tc(?: [^>]*)?>/.exec(tcXml)?.[0]
  if (!openTag) return null
  const tblSegs = xmlSegments(tcXml, 'w:tbl', openTag.length, tcXml.length)
  if (tblSegs.length === 0) return null
  let out = ''
  let cursor = 0
  tblSegs.forEach((seg, i) => {
    const grid = nested[i]
    if (!grid) return
    out +=
      tcXml.slice(cursor, seg.start) + patchTableCellTexts(tcXml.slice(seg.start, seg.end), grid)
    cursor = seg.end
  })
  return out + tcXml.slice(cursor)
}

// ---- textbox paragraph patching ----

/**
 * Replacement content for one textbox paragraph. `runs` carry the full rich
 * style (bold, color, size, ...) and are regenerated as fresh OOXML runs.
 * `align`: undefined keeps the original pPr untouched, null removes w:jc,
 * a value rewrites it.
 */
export interface TextboxParaPatch {
  runs: Run[]
  align?: 'left' | 'center' | 'right' | 'justify' | 'distribute' | null
}

/** plain text of one w:p fragment (w:t + tabs/breaks), for change detection */
function paraPlainText(pXml: string): string {
  let out = ''
  const re =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:tab>\s*<\/w:tab>|<w:br\/>|<w:cr\/>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(pXml)) !== null) {
    if (m[0].startsWith('<w:tab')) out += '\t'
    else if (m[0] === '<w:br/>' || m[0] === '<w:cr/>') out += '\n'
    else {
      out += m[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&')
    }
  }
  return out
}

/** set or remove w:jc among a pPr's own children (creating pPr when needed) */
function pPrWithJc(pPr: string, align: TextboxParaPatch['align']): string {
  const open = /^<w:pPr[^>]*?(?=\/?>)/.exec(pPr)?.[0] ?? '<w:pPr'
  const inner = pPr.endsWith('</w:pPr>') ? pPr.slice(open.length + 1, -'</w:pPr>'.length) : ''
  const children = splitXmlChildren(inner).filter((c) => c.name !== 'w:jc')
  const val = align === 'justify' ? 'both' : align
  if (val) {
    const order = (name: string) => PPR_CHILD_ORDER.indexOf(name)
    const at = children.findIndex((c) => order(c.name) > order('w:jc'))
    const jc = { name: 'w:jc', xml: `<w:jc w:val="${val}"/>` }
    children.splice(at < 0 ? children.length : at, 0, jc)
  }
  if (children.length === 0 && open === '<w:pPr') return ''
  return `${open}>${children.map((c) => c.xml).join('')}</w:pPr>`
}

/**
 * Rebuild the paragraphs of one w:txbxContent. `paras[i]` = null keeps the
 * original paragraph bytes; a patch regenerates the paragraph from its rich
 * runs, reusing the nearest original paragraph's pPr (extra new paragraphs
 * inherit the last original's pPr). Original paragraphs beyond paras.length
 * are dropped (paragraph deleted in the editor).
 */
function patchTxbxContent(
  segXml: string,
  paras: ReadonlyArray<TextboxParaPatch | null | undefined>,
): string | null {
  const open = /^<w:txbxContent(?:\s[^>]*)?>/.exec(segXml)?.[0]
  if (!open) return null
  const children = splitXmlChildren(segXml.slice(open.length, -'</w:txbxContent>'.length))
  const originals = children.filter((c) => c.name === 'w:p').map((c) => c.xml)
  if (originals.length === 0) return null
  const parts = paras.map((patch, i) => {
    if (patch == null) return originals[i] ?? ''
    const template = originals[Math.min(i, originals.length - 1)]
    let pPr = rawPPrOf(template) ?? ''
    if (patch.align !== undefined) pPr = pPrWithJc(pPr, patch.align)
    // no rel allocation inside textboxes: only links that already have an rId
    // survive re-generation, new links degrade to plain text
    return `<w:p>${pPr}${runsXml(patch.runs, null)}</w:p>`
  })
  let i = 0
  const inner = children.map((child) => {
    if (child.name !== 'w:p') return child.xml
    const index = i++
    return i === originals.length ? parts.slice(index).join('') : (parts[index] ?? '')
  })
  return open + inner.join('') + '</w:txbxContent>'
}

/**
 * Text patches for the anchored boxes of one paragraph fragment. `byIndex` is
 * sparse, indexed by TextboxDisplay.txbxIndex — the ordinal of the box's
 * w:txbxContent among all non-fallback segments, empty ones included, so the
 * mapping survives paragraphs that mix text-bearing boxes with ink-only
 * shapes. `inject` carries the first text of shapes that have no
 * w:txbxContent at all, addressed by their wps:cNvPr id.
 */
export interface TextboxParasPatchSet {
  byIndex?: ReadonlyArray<ReadonlyArray<TextboxParaPatch | null | undefined> | null | undefined>
  inject?: ReadonlyArray<{ shapeId: string; paras: TextboxParaPatch[] }>
}

/**
 * Replace textbox paragraphs and keep VML twins in the same AlternateContent
 * in sync. Callers saving a whole part can rebuild when a requested box was
 * missing from the source XML.
 */
export function patchTextboxContents(
  xml: string,
  byIndex: NonNullable<TextboxParasPatchSet['byIndex']>,
): { xml: string; complete: boolean } {
  if (byIndex.length === 0) return { xml, complete: true }
  const segs = xmlSegments(xml, 'w:txbxContent', 0, xml.length)
  const alternates = xmlSegments(xml, 'mc:AlternateContent', 0, xml.length)
  const fallbacks = xmlSegments(xml, 'mc:Fallback', 0, xml.length)
  let out = ''
  let cursor = 0
  let ordinal = 0
  let applied = 0
  let group: (typeof alternates)[number] | undefined
  let firstChoice = 0
  let fallbackIndex = 0
  for (const seg of segs) {
    const contains = (range: { start: number; end: number }) =>
      seg.start >= range.start && seg.end <= range.end
    const alternate = alternates.find(contains)
    if (alternate !== group) {
      group = alternate
      firstChoice = ordinal
      fallbackIndex = 0
    }
    const fallback = fallbacks.some(contains)
    const index = fallback ? firstChoice + fallbackIndex++ : ordinal++
    if (fallback && (!group || index >= ordinal)) continue
    const paras = byIndex[index]
    if (paras == null) continue
    const patched = patchTxbxContent(xml.slice(seg.start, seg.end), paras)
    if (patched === null) continue
    if (!fallback) applied++
    out += xml.slice(cursor, seg.start) + patched
    cursor = seg.end
  }
  return { xml: out + xml.slice(cursor), complete: applied === byIndex.filter(Boolean).length }
}

export function patchTextboxParas(paragraphXml: string, patches: TextboxParasPatchSet): string {
  let { xml } = patchTextboxContents(paragraphXml, patches.byIndex ?? [])
  for (const entry of patches.inject ?? []) xml = injectShapeText(xml, entry)
  return xml
}

/**
 * First text on a shape that has no <w:txbxContent>: inject a fresh wps:txbx
 * into the shape carrying the cNvPr id, before wps:bodyPr per the
 * CT_WordprocessingShape sequence. Word centers shape text, so a bodyPr
 * without an anchor gains anchor="ctr" — matching the editable box's live
 * preview. A shape that already has a txbx (stale inject) has its content
 * rewritten instead. The VML fallback twin is left alone: only pre-2010 Word
 * builds read it, and pairing it up is not worth corrupting on a miss.
 */
function injectShapeText(
  paragraphXml: string,
  entry: { shapeId: string; paras: TextboxParaPatch[] },
): string {
  for (const seg of xmlSegments(paragraphXml, 'wps:wsp', 0, paragraphXml.length)) {
    let shapeXml = paragraphXml.slice(seg.start, seg.end)
    const id = /<wps:cNvPr\b[^>]*\bid="([^"]+)"/.exec(shapeXml)?.[1]
    if (id !== entry.shapeId) continue
    if (shapeXml.includes('<wps:txbx')) {
      const content = xmlSegments(shapeXml, 'w:txbxContent', 0, shapeXml.length)[0]
      if (!content) return paragraphXml
      const patched = patchTxbxContent(shapeXml.slice(content.start, content.end), entry.paras)
      if (patched === null) return paragraphXml
      shapeXml = shapeXml.slice(0, content.start) + patched + shapeXml.slice(content.end)
    } else {
      const body = entry.paras
        .map((p) => `<w:p>${pPrWithJc('', p.align)}${runsXml(p.runs, null)}</w:p>`)
        .join('')
      const txbx = `<wps:txbx><w:txbxContent>${body}</w:txbxContent></wps:txbx>`
      const bodyPrAt = shapeXml.search(/<wps:bodyPr[\s/>]/)
      shapeXml =
        bodyPrAt === -1
          ? shapeXml.replace('</wps:wsp>', () => `${txbx}<wps:bodyPr anchor="ctr"/></wps:wsp>`)
          : shapeXml.slice(0, bodyPrAt) +
            txbx +
            shapeXml
              .slice(bodyPrAt)
              .replace(/<wps:bodyPr\b(?![^>]*\banchor=")/, '<wps:bodyPr anchor="ctr"')
    }
    return paragraphXml.slice(0, seg.start) + shapeXml + paragraphXml.slice(seg.end)
  }
  return paragraphXml
}

/**
 * Resize the shape's own a:ext, the one in its wps:spPr/a:xfrm, keeping the dimension
 * that was not patched. The first a:ext in a drawing is not necessarily the shape's:
 * a textbox that holds a picture carries that picture's a:ext too, so writing the new
 * size there resized the picture and left the box at its old size. A shape without an
 * explicit transform is left alone rather than resized through someone else's a:ext.
 */
function setShapeExt(drawingXml: string, size: { cx?: number; cy?: number }): string {
  const spPr = /<wps:spPr(?:\s[^>]*)?>[\s\S]*?<\/wps:spPr>|<wps:spPr(?:\s[^>]*)?\/>/.exec(
    drawingXml,
  )
  if (!spPr) return drawingXml
  const tag = /<a:ext\b[^>]*?(?:\/>|><\/a:ext>)/.exec(spPr[0])
  if (!tag) return drawingXml
  const cx = size.cx ?? /\bcx="(\d+)"/.exec(tag[0])?.[1]
  const cy = size.cy ?? /\bcy="(\d+)"/.exec(tag[0])?.[1]
  if (cx == null || cy == null) return drawingXml
  const resized = `<a:ext cx="${cx}" cy="${cy}"/>`
  return (
    drawingXml.slice(0, spPr.index) +
    spPr[0].slice(0, tag.index) +
    resized +
    spPr[0].slice(tag.index + tag[0].length) +
    drawingXml.slice(spPr.index + spPr[0].length)
  )
}

/** Resize fixed DrawingML textboxes while preserving their anchors and styling. */
export function patchTextboxHeights(
  paragraphXml: string,
  heightsPx: ReadonlyArray<number | null | undefined>,
): string {
  if (heightsPx.every((height) => height == null)) return paragraphXml
  const drawings = xmlSegments(paragraphXml, 'w:drawing', 0, paragraphXml.length)
  let out = ''
  let cursor = 0
  let boxIndex = -1
  for (const drawing of drawings) {
    const drawingXml = paragraphXml.slice(drawing.start, drawing.end)
    if (!drawingXml.includes('<w:txbxContent') || paraPlainText(drawingXml) === '') continue
    boxIndex++
    const heightPx = heightsPx[boxIndex]
    if (!heightPx) continue
    const cy = Math.max(1, Math.round(heightPx * EMU_PER_PX))
    const resized = setShapeExt(
      drawingXml.replace(/(<wp:extent\b[^>]*\bcy=")\d+(")/, `$1${cy}$2`),
      { cy },
    )
    out += paragraphXml.slice(cursor, drawing.start) + resized
    cursor = drawing.end
  }
  let resizedXml = out + paragraphXml.slice(cursor)

  let fallbackIndex = -1
  resizedXml = resizedXml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, (fallback) => {
    if (!fallback.includes('<w:txbxContent') || paraPlainText(fallback) === '') return fallback
    fallbackIndex++
    const heightPx = heightsPx[fallbackIndex]
    if (!heightPx) return fallback
    return fallback.replace(
      /(style="[^"]*\bheight:)\s*[\d.]+(pt|px)/,
      (_whole, prefix: string, unit: string) => {
        const value =
          unit === 'pt' ? Math.round(heightPx * 75) / 100 : Math.round(heightPx * 100) / 100
        return `${prefix}${value}${unit}`
      },
    )
  })
  return resizedXml
}

/** Connector/line prsts rendered as display boxes despite having no text body */
const LINE_SHAPE_RE =
  /<a:prstGeom[^>]*prst="(?:line|straightConnector1|bentConnector[234]|curvedConnector[234])"/

/** Same drawing set extractTextboxes yields boxes for (keeps patch indexes aligned) */
function isBoxDrawing(drawingXml: string): boolean {
  if (drawingXml.includes('<w:txbxContent') && paraPlainText(drawingXml) !== '') return true
  return LINE_SHAPE_RE.test(drawingXml) && drawingXml.includes('<wp:wrapSquare')
}

export interface TextboxSizePatch {
  wPx?: number | null
  hPx?: number | null
}

/** Resize fixed DrawingML textboxes/shapes while preserving anchors and styling. */
export function patchTextboxSizes(
  paragraphXml: string,
  sizes: ReadonlyArray<TextboxSizePatch | null | undefined>,
): string {
  if (sizes.every((size) => size == null || (size.wPx == null && size.hPx == null)))
    return paragraphXml
  const drawings = xmlSegments(paragraphXml, 'w:drawing', 0, paragraphXml.length)
  let out = ''
  let cursor = 0
  let boxIndex = -1
  for (const drawing of drawings) {
    const drawingXml = paragraphXml.slice(drawing.start, drawing.end)
    if (!isBoxDrawing(drawingXml)) continue
    boxIndex++
    const size = sizes[boxIndex]
    if (!size || (size.wPx == null && size.hPx == null)) continue
    let resized = drawingXml
    if (size.wPx != null) {
      const cx = Math.max(1, Math.round(size.wPx * EMU_PER_PX))
      resized = setShapeExt(resized.replace(/(<wp:extent\b[^>]*\bcx=")\d+(")/, `$1${cx}$2`), {
        cx,
      })
    }
    if (size.hPx != null) {
      const cy = Math.max(1, Math.round(size.hPx * EMU_PER_PX))
      resized = setShapeExt(resized.replace(/(<wp:extent\b[^>]*\bcy=")\d+(")/, `$1${cy}$2`), {
        cy,
      })
      // a fixed height only sticks if Word stops auto-fitting the shape
      resized = resized.replace(
        /<a:spAutoFit\s*\/>|<a:spAutoFit\s*>\s*<\/a:spAutoFit>/,
        '<a:noAutofit/>',
      )
    }
    out += paragraphXml.slice(cursor, drawing.start) + resized
    cursor = drawing.end
  }
  let resizedXml = out + paragraphXml.slice(cursor)

  let fallbackIndex = -1
  resizedXml = resizedXml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, (fallback) => {
    if (!isBoxDrawing(fallback) && !fallback.includes('<w:txbxContent')) return fallback
    if (fallback.includes('<w:txbxContent') && paraPlainText(fallback) === '') return fallback
    fallbackIndex++
    const size = sizes[fallbackIndex]
    if (!size) return fallback
    let next = fallback
    if (size.hPx != null) {
      next = next.replace(
        /(style="[^"]*\bheight:)\s*[\d.]+(pt|px)/,
        (_whole, prefix: string, unit: string) => {
          const value =
            unit === 'pt' ? Math.round(size.hPx! * 75) / 100 : Math.round(size.hPx! * 100) / 100
          return `${prefix}${value}${unit}`
        },
      )
    }
    if (size.wPx != null) {
      next = next.replace(
        /(style="[^"]*\bwidth:)\s*[\d.]+(pt|px)/,
        (_whole, prefix: string, unit: string) => {
          const value =
            unit === 'pt' ? Math.round(size.wPx! * 75) / 100 : Math.round(size.wPx! * 100) / 100
          return `${prefix}${value}${unit}`
        },
      )
    }
    return next
  })
  return resizedXml
}

export interface ShapeStylePatch {
  /** solid fill hex without '#'; null = a:noFill; undefined = keep */
  fillHex?: string | null
  /** outline color hex without '#'; null = no outline; undefined = keep */
  borderHex?: string | null
}

/** Replace the first fill slot (a:solidFill/a:noFill) inside an XML slice. */
function replaceFillSlot(xml: string, hex: string | null): string {
  const markup = hex ? `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>` : '<a:noFill/>'
  if (/<a:solidFill>[\s\S]*?<\/a:solidFill>/.test(xml)) {
    return xml.replace(/<a:solidFill>[\s\S]*?<\/a:solidFill>/, markup)
  }
  if (xml.includes('<a:noFill/>')) return xml.replace('<a:noFill/>', markup)
  return xml
}

/** Recolor floating shapes/textboxes/lines (same drawing set as extractTextboxes). */
export function patchShapeStyles(
  paragraphXml: string,
  styles: ReadonlyArray<ShapeStylePatch | null | undefined>,
): string {
  if (styles.every((s) => s == null || (s.fillHex === undefined && s.borderHex === undefined)))
    return paragraphXml
  const drawings = xmlSegments(paragraphXml, 'w:drawing', 0, paragraphXml.length)
  let out = ''
  let cursor = 0
  let boxIndex = -1
  for (const drawing of drawings) {
    let drawingXml = paragraphXml.slice(drawing.start, drawing.end)
    if (!isBoxDrawing(drawingXml)) continue
    boxIndex++
    const style = styles[boxIndex]
    if (!style || (style.fillHex === undefined && style.borderHex === undefined)) continue
    const spPrMatch = /<wps:spPr>[\s\S]*?<\/wps:spPr>/.exec(drawingXml)
    if (spPrMatch) {
      let spPr = spPrMatch[0]
      const lnStart = spPr.search(/<a:ln[\s>]/)
      if (style.fillHex !== undefined) {
        // the shape fill slot lives before a:ln; outline colors stay untouched
        const head = lnStart === -1 ? spPr : spPr.slice(0, lnStart)
        const tail = lnStart === -1 ? '' : spPr.slice(lnStart)
        spPr = replaceFillSlot(head, style.fillHex) + tail
      }
      if (style.borderHex !== undefined) {
        const lnMatch = /<a:ln[\s>][\s\S]*?<\/a:ln>/.exec(spPr)
        if (lnMatch) {
          const ln = replaceFillSlot(lnMatch[0], style.borderHex)
          spPr = spPr.replace(lnMatch[0], () => ln)
        } else if (style.borderHex) {
          spPr = spPr.replace(
            '</wps:spPr>',
            `<a:ln><a:solidFill><a:srgbClr val="${style.borderHex}"/></a:solidFill></a:ln></wps:spPr>`,
          )
        }
      }
      drawingXml = drawingXml.replace(spPrMatch[0], () => spPr)
    }
    out += paragraphXml.slice(cursor, drawing.start) + drawingXml
    cursor = drawing.end
  }
  return out + paragraphXml.slice(cursor)
}

/** Rewrite the first drawing's extent (chart/SmartArt graphicFrame paragraphs). */
export function patchDrawingExtent(paragraphXml: string, wPx: number, hPx: number): string {
  const cx = Math.max(1, Math.round(wPx * EMU_PER_PX))
  const cy = Math.max(1, Math.round(hPx * EMU_PER_PX))
  return paragraphXml
    .replace(/(<wp:extent\b[^>]*\bcx=")\d+(")/, `$1${cx}$2`)
    .replace(/(<wp:extent\b[^>]*\bcy=")\d+(")/, `$1${cy}$2`)
    .replace(/(<a:ext\b[^>]*\bcx=")\d+(")/, `$1${cx}$2`)
    .replace(/(<a:ext\b[^>]*\bcy=")\d+(")/, `$1${cy}$2`)
}

/** Insertable line/connector kinds: stroke-only wps:wsp with optional arrow ends */
export const LINE_KINDS: Record<string, { prst: string; head?: boolean; tail?: boolean }> = {
  line: { prst: 'line' },
  lineArrow: { prst: 'straightConnector1', tail: true },
  lineArrowDouble: { prst: 'straightConnector1', head: true, tail: true },
  lineBent: { prst: 'bentConnector3' },
  lineCurved: { prst: 'curvedConnector3' },
}

/** Insert a floating stroke-only line/connector paragraph (wp:anchor + wps:wsp). */
export function buildLineParagraphXml(opts: {
  kind: string
  widthEmu?: number
  heightEmu?: number
  id?: number
  colorHex?: string
}): string {
  const def = LINE_KINDS[opts.kind] ?? LINE_KINDS.line
  const widthEmu = opts.widthEmu ?? 1800000
  const heightEmu = opts.heightEmu ?? 114300
  const id = opts.id ?? 1
  const colorHex = opts.colorHex ?? '000000'

  const ln =
    `<a:ln w="12700"><a:solidFill><a:srgbClr val="${colorHex}"/></a:solidFill>` +
    (def.head ? '<a:headEnd type="triangle"/>' : '') +
    (def.tail ? '<a:tailEnd type="triangle"/>' : '') +
    `</a:ln>`

  const spPr =
    `<wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>` +
    `<a:prstGeom prst="${def.prst}"><a:avLst/></a:prstGeom>` +
    `<a:noFill/>` +
    ln +
    `</wps:spPr>`

  const wsp =
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr/>` +
    spPr +
    `<wps:bodyPr/>` +
    `</wps:wsp>`

  const graphicData =
    `<a:graphicData xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData>`

  const graphic = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${graphicData}</a:graphic>`

  const anchor =
    `<wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ` +
    `relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/>` +
    `<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${widthEmu}" cy="${heightEmu}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:wrapSquare wrapText="bothSides"/>` +
    `<wp:docPr id="${id}" name="${def.prst} ${id}"/>` +
    graphic +
    `</wp:anchor>`

  const mcNs =
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const mcChoice = `<mc:Choice Requires="wps"><w:drawing>${anchor}</w:drawing></mc:Choice>`
  const vmlLine =
    `<v:line xmlns:v="urn:schemas-microsoft-com:vml" ` +
    `from="0,0" to="${Math.round(widthEmu / EMU_PER_PT)}pt,${Math.round(heightEmu / EMU_PER_PT)}pt" ` +
    `strokecolor="#${colorHex}"/>`
  const mcFallback = `<mc:Fallback><w:pict>${vmlLine}</w:pict></mc:Fallback>`

  return `<w:p><w:r><mc:AlternateContent ${mcNs}>${mcChoice}${mcFallback}</mc:AlternateContent></w:r></w:p>`
}

/** CT_PPr child sequence (subset), for schema-ordered assembly and merging */
export const PPR_CHILD_ORDER = [
  'w:pStyle',
  'w:keepNext',
  'w:keepLines',
  'w:pageBreakBefore',
  'w:framePr',
  'w:widowControl',
  'w:numPr',
  'w:suppressLineNumbers',
  'w:pBdr',
  'w:shd',
  'w:tabs',
  'w:suppressAutoHyphens',
  'w:kinsoku',
  'w:wordWrap',
  'w:overflowPunct',
  'w:topLinePunct',
  'w:autoSpaceDE',
  'w:autoSpaceDN',
  'w:bidi',
  'w:adjustRightInd',
  'w:snapToGrid',
  'w:spacing',
  'w:ind',
  'w:contextualSpacing',
  'w:mirrorIndents',
  'w:suppressOverlap',
  'w:jc',
  'w:textDirection',
  'w:textAlignment',
  'w:textboxTightWrap',
  'w:outlineLvl',
  'w:divId',
  'w:cnfStyle',
  'w:rPr',
  'w:sectPr',
  'w:pPrChange',
]

interface PPrChild {
  name: string
  xml: string
}

/** w:spacing element for a ParaFormat ('' when nothing is set) — shared by body and table-cell paragraphs */
function paraSpacingXml(format: ParaFormat): string {
  const attrs: string[] = []
  if (format.spaceBefore && format.spaceBefore > 0) {
    attrs.push(`w:before="${Math.round(format.spaceBefore)}"`)
  }
  const lines = format.spacingLines
  if (lines?.before !== undefined) attrs.push(`w:beforeLines="${Math.round(lines.before)}"`)
  // explicit "0" must be written back: a bare literal would not override a
  // style-chain autospacing (Word resolves the attributes independently)
  if (format.spaceBeforeAuto !== undefined)
    attrs.push(`w:beforeAutospacing="${format.spaceBeforeAuto ? 1 : 0}"`)
  // explicit 0 overrides the style's space-after in Word, so it must be written back
  if (format.spaceAfter !== undefined && format.spaceAfter >= 0) {
    attrs.push(`w:after="${Math.round(format.spaceAfter)}"`)
  }
  if (lines?.after !== undefined) attrs.push(`w:afterLines="${Math.round(lines.after)}"`)
  if (format.spaceAfterAuto !== undefined)
    attrs.push(`w:afterAutospacing="${format.spaceAfterAuto ? 1 : 0}"`)
  if ((format.lineRule === 'exact' || format.lineRule === 'atLeast') && format.lineRawTwips) {
    // Exact/at-least line height: write the twips back verbatim (previously only auto was
    // recognized, so edited paragraphs lost their line spacing)
    attrs.push(`w:line="${Math.round(format.lineRawTwips)}"`, `w:lineRule="${format.lineRule}"`)
  } else if (format.lineSpacing && format.lineSpacing > 0) {
    attrs.push(`w:line="${Math.round(format.lineSpacing * 240)}"`, 'w:lineRule="auto"')
  }
  return attrs.length > 0 ? `<w:spacing ${attrs.join(' ')}/>` : ''
}

/** pPr children the ParaFormat model owns (rebuilt on format edits) */
function formatPPrChildren(format: ParaFormat | undefined): PPrChild[] {
  if (!format) return []
  const out: PPrChild[] = []
  if (format.pageBreakBefore) out.push({ name: 'w:pageBreakBefore', xml: '<w:pageBreakBefore/>' })
  for (const tag of PPR_FLAG_TAGS) {
    const v = format[PPR_FLAG_FIELDS[tag]]
    if (v !== undefined) out.push({ name: tag, xml: v ? `<${tag}/>` : `<${tag} w:val="0"/>` })
  }
  if (format.borders) {
    const style = format.borderStyle
    const defaultSz = Math.max(2, Math.round(style?.szEighths ?? 4))
    // ECMA-376 17.3.4: an omitted w:space is 0; the renderer pads an undeclared side by the same 0
    const space = Math.min(31, Math.max(0, Math.round(style?.spacePt ?? 0)))
    const defaultColor = style?.color ? escapeXmlAttr(style.color) : 'auto'
    const line = (side: string, ch: 't' | 'b' | 'l' | 'r') => {
      const declared = format.borderLines?.[ch]
      const sz = declared?.szPt ? Math.max(1, Math.round(declared.szPt * 8)) : defaultSz
      const color = declared?.color ? escapeXmlAttr(declared.color) : defaultColor
      const sp =
        declared?.spacePt !== undefined
          ? Math.min(31, Math.max(0, Math.round(declared.spacePt)))
          : space
      return `<w:${side} w:val="single" w:sz="${sz}" w:space="${sp}" w:color="${color}"/>`
    }
    const sides: string[] = []
    // schema order inside pBdr: top, left, bottom, right
    if (format.borders.includes('t')) sides.push(line('top', 't'))
    if (format.borders.includes('l')) sides.push(line('left', 'l'))
    if (format.borders.includes('b')) sides.push(line('bottom', 'b'))
    if (format.borders.includes('r')) sides.push(line('right', 'r'))
    if (sides.length > 0) out.push({ name: 'w:pBdr', xml: `<w:pBdr>${sides.join('')}</w:pBdr>` })
  }
  if (format.shadingFill) {
    out.push({
      name: 'w:shd',
      xml: `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXmlAttr(format.shadingFill)}"/>`,
    })
  }
  if (format.bidi) out.push({ name: 'w:bidi', xml: '<w:bidi/>' })
  const spacing = paraSpacingXml(format)
  if (spacing) out.push({ name: 'w:spacing', xml: spacing })
  const indAttrs: string[] = []
  // w:left/w:right are signed in OOXML — negative indents (text extending
  // into the margin) are valid and must survive a paragraph rebuild; the
  // old > 0 guard silently dropped them, shifting rebuilt paragraphs
  // rightward on save.
  // explicit w:left="0" must be written back: it cancels a numbering-level indent
  if (format.indentLeft !== undefined) indAttrs.push(`w:left="${Math.round(format.indentLeft)}"`)
  if (format.indentRight !== undefined) indAttrs.push(`w:right="${Math.round(format.indentRight)}"`)
  if (format.indentFirstLine !== undefined) {
    if (format.indentFirstLine >= 0)
      indAttrs.push(`w:firstLine="${Math.round(format.indentFirstLine)}"`)
    else indAttrs.push(`w:hanging="${Math.round(-format.indentFirstLine)}"`)
  }
  indAttrs.push(...charIndentAttrs(format.indentChars, undefined))
  if (indAttrs.length > 0) out.push({ name: 'w:ind', xml: `<w:ind ${indAttrs.join(' ')}/>` })
  if (format.align) {
    let jc: string = format.align === 'justify' ? 'both' : format.align
    // convert visual value back to Word's logical value (inverse of the parse side)
    if (format.bidi && (jc === 'left' || jc === 'right')) jc = jc === 'left' ? 'right' : 'left'
    out.push({ name: 'w:jc', xml: `<w:jc w:val="${escapeXmlAttr(jc)}"/>` })
  }
  // rel stops (w:ptab mirrors) and style-inherited stops are display-only: never written into w:tabs
  const realStops = (format.tabStops ?? []).filter((ts) => !ts.rel && !ts.inherited)
  if (realStops.length > 0) {
    const tabXml = realStops
      .map((ts) => {
        let xml = `<w:tab w:val="${escapeXmlAttr(ts.val)}" w:pos="${wholeNumber(ts.pos)}"`
        if (ts.leader && ts.leader !== 'none') xml += ` w:leader="${escapeXmlAttr(ts.leader)}"`
        return xml + '/>'
      })
      .join('')
    out.push({ name: 'w:tabs', xml: `<w:tabs>${tabXml}</w:tabs>` })
  }
  if (format.textDirection) {
    out.push({
      name: 'w:textDirection',
      xml: `<w:textDirection w:val="${escapeXmlAttr(format.textDirection)}"/>`,
    })
  }
  if (format.frame) {
    out.push({ name: 'w:framePr', xml: framePrXml(format.frame) })
  } else if (format.dropCap) {
    const type = oneOf(format.dropCap.type, ['drop', 'margin'], 'drop')
    const lines = Math.max(1, wholeNumber(format.dropCap.lines) || 3)
    out.push({
      name: 'w:framePr',
      xml: `<w:framePr w:dropCap="${type}" w:lines="${lines}" w:wrap="around" w:vAnchor="text" w:hAnchor="text"/>`,
    })
  }
  if (format.emptyRunSizeHalfPoints) {
    const sz = Math.round(format.emptyRunSizeHalfPoints)
    out.push({ name: 'w:rPr', xml: `<w:rPr><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>` })
  }
  return out
}

/** a model number as a whole XML attribute value (0 when it is not a finite number) */
function wholeNumber(value: unknown): number {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? n : 0
}

/** an enumerated attribute value, or the fallback when the model holds anything else */
function oneOf<T extends string, F extends string | null>(
  value: unknown,
  allowed: readonly T[],
  fallback: F,
): T | F {
  return allowed.includes(value as T) ? (value as T) : fallback
}

/** positioned paragraph frame (P19): w:framePr with absolute x/y, Word's attribute order */
function framePrXml(frame: ParaFrame): string {
  const attrs = [`w:w="${wholeNumber(frame.wTwips)}"`]
  if (frame.hTwips !== undefined) {
    const hRule = oneOf(frame.hRule, ['atLeast', 'exact'], 'atLeast')
    attrs.push(`w:h="${wholeNumber(frame.hTwips)}"`, `w:hRule="${hRule}"`)
  }
  if (frame.vSpaceTwips) attrs.push(`w:vSpace="${wholeNumber(frame.vSpaceTwips)}"`)
  if (frame.hSpaceTwips) attrs.push(`w:hSpace="${wholeNumber(frame.hSpaceTwips)}"`)
  const anchors = ['page', 'margin', 'text'] as const
  attrs.push(
    `w:wrap="${oneOf(frame.wrap, ['none', 'around', 'through', 'notBeside', 'auto', 'tight'], 'none')}"`,
    `w:vAnchor="${oneOf(frame.vAnchor, anchors, 'page')}"`,
    `w:hAnchor="${oneOf(frame.hAnchor, anchors, 'page')}"`,
    `w:x="${wholeNumber(frame.xTwips)}"`,
  )
  const xAlign = oneOf(frame.xAlign, ['left', 'center', 'right', 'inside', 'outside'], null)
  if (xAlign) attrs.push(`w:xAlign="${xAlign}"`)
  attrs.push(`w:y="${wholeNumber(frame.yTwips)}"`)
  const yAlign = oneOf(
    frame.yAlign,
    ['top', 'center', 'bottom', 'inside', 'outside', 'inline'],
    null,
  )
  if (yAlign) attrs.push(`w:yAlign="${yAlign}"`)
  if (frame.anchorLock) attrs.push('w:anchorLock="1"')
  return `<w:framePr ${attrs.join(' ')}/>`
}

/** tri-state pPr flags: undefined = not edited (raw bytes kept), false = explicit w:val="0" overriding the style */
const PPR_FLAG_FIELDS = {
  'w:keepNext': 'keepNext',
  'w:keepLines': 'keepLines',
  'w:widowControl': 'widowControl',
  'w:suppressLineNumbers': 'suppressLineNumbers',
  'w:contextualSpacing': 'contextualSpacing',
} as const
const PPR_FLAG_TAGS = Object.keys(PPR_FLAG_FIELDS) as Array<keyof typeof PPR_FLAG_FIELDS>

const FORMAT_MANAGED_TAGS = new Set([
  'w:pageBreakBefore',
  'w:pBdr',
  'w:shd',
  'w:bidi',
  'w:spacing',
  'w:ind',
  'w:jc',
])

/** top-level child elements of an XML fragment (depth-aware, attrs kept) */
export function splitXmlChildren(xml: string): PPrChild[] {
  const out: PPrChild[] = []
  const tagRe = /<(\/?)([A-Za-z0-9:._-]+)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g
  let depth = 0
  let start = -1
  let name = ''
  let match: RegExpExecArray | null
  while ((match = tagRe.exec(xml)) !== null) {
    const closing = match[1] === '/'
    const selfClosing = match[3].endsWith('/')
    if (closing) {
      depth--
      if (depth === 0) out.push({ name, xml: xml.slice(start, match.index + match[0].length) })
    } else if (selfClosing) {
      if (depth === 0) out.push({ name: match[2], xml: match[0] })
    } else {
      if (depth === 0) {
        start = match.index
        name = match[2]
      }
      depth++
    }
  }
  return out
}

/** mirrors JC_ALIGN on the parse side (kept local: parse.ts imports from this module) */
const JC_TO_ALIGN: Record<string, ParaFormat['align']> = {
  left: 'left',
  start: 'left',
  center: 'center',
  right: 'right',
  end: 'right',
  both: 'justify',
  lowKashida: 'justify',
  mediumKashida: 'justify',
  highKashida: 'justify',
  thaiDistribute: 'justify',
  distribute: 'distribute',
}

function rawSpacingUnchanged(raw: string | undefined, f: ParaFormat): boolean {
  const rule = rawAttr(raw, 'w:lineRule') ?? 'auto'
  const line = parseInt(rawAttr(raw, 'w:line') ?? '', 10)
  const before = parseInt(rawAttr(raw, 'w:before') ?? '', 10)
  const afterStr = rawAttr(raw, 'w:after')
  const after = parseInt(afterStr ?? '', 10)
  const rawBefore = before > 0 ? before : undefined
  const rawAfter = afterStr !== undefined && after >= 0 ? after : undefined
  const fBefore = f.spaceBefore && f.spaceBefore > 0 ? Math.round(f.spaceBefore) : undefined
  const fAfter =
    f.spaceAfter !== undefined && f.spaceAfter >= 0 ? Math.round(f.spaceAfter) : undefined
  if (rawBefore !== fBefore || rawAfter !== fAfter) return false
  const rawAuto = (v: string | undefined): boolean | undefined =>
    v === undefined ? undefined : v === '1' || v === 'true'
  if (rawAuto(rawAttr(raw, 'w:beforeAutospacing')) !== f.spaceBeforeAuto) return false
  if (rawAuto(rawAttr(raw, 'w:afterAutospacing')) !== f.spaceAfterAuto) return false
  if ((f.lineRule === 'exact' || f.lineRule === 'atLeast') && f.lineRawTwips) {
    return line > 0 && rule === f.lineRule && line === Math.round(f.lineRawTwips)
  }
  if (f.lineSpacing && f.lineSpacing > 0) {
    return line > 0 && rule === 'auto' && Math.round((line / 240) * 100) / 100 === f.lineSpacing
  }
  return !(line > 0)
}

function rawIndUnchanged(raw: string | undefined, f: ParaFormat): boolean {
  const left = parseInt(rawAttr(raw, 'w:left') ?? rawAttr(raw, 'w:start') ?? '', 10)
  const right = parseInt(rawAttr(raw, 'w:right') ?? rawAttr(raw, 'w:end') ?? '', 10)
  const firstLine = parseInt(rawAttr(raw, 'w:firstLine') ?? '', 10)
  const hanging = parseInt(rawAttr(raw, 'w:hanging') ?? '', 10)
  // mirrors the parse side: an explicit 0 stays distinct from absent
  const rawLeft = Number.isFinite(left) ? left : undefined
  const rawRight = Number.isFinite(right) ? right : undefined
  const rawFirst =
    hanging > 0
      ? -hanging
      : firstLine > 0
        ? firstLine
        : Number.isFinite(firstLine) || Number.isFinite(hanging)
          ? 0
          : undefined
  const norm = (v: number | undefined) => (v !== undefined ? Math.round(v) : undefined)
  return (
    rawLeft === norm(f.indentLeft) &&
    rawRight === norm(f.indentRight) &&
    rawFirst === norm(f.indentFirstLine)
  )
}

function rawPBdrUnchanged(raw: string | undefined, f: ParaFormat): boolean {
  let rawBorders = ''
  const rawLines: NonNullable<ParaFormat['borderLines']> = {}
  if (raw) {
    const inner = raw.replace(/^<w:pBdr[^>]*>/, '').replace(/<\/w:pBdr>$/, '')
    const kids = splitXmlChildren(inner)
    for (const [side, ch] of [
      ['top', 't'],
      ['bottom', 'b'],
      ['left', 'l'],
      ['right', 'r'],
    ] as const) {
      const el = kids.find((k) => k.name === `w:${side}`)
      // mirror extractParaFormat: nil is a reset, not a border, or the raw/model
      // comparison never matches and the pBdr always gets rebuilt from the model
      const val = el ? rawAttr(el.xml, 'w:val') : undefined
      if (!el || val === 'none' || val === 'nil') continue
      rawBorders += ch
      const color = rawAttr(el.xml, 'w:color')
      const sz = parseInt(rawAttr(el.xml, 'w:sz') ?? '', 10)
      const line: NonNullable<ParaFormat['borderLines']>[typeof ch] = {}
      if (color && color !== 'auto') line.color = color
      if (Number.isFinite(sz) && sz > 0) line.szPt = sz / 8
      const space = parseInt(rawAttr(el.xml, 'w:space') ?? '', 10)
      if (Number.isFinite(space) && space > 0) line.spacePt = space
      if (line.color !== undefined || line.szPt !== undefined || line.spacePt !== undefined)
        rawLines[ch] = line
    }
  }
  const norm = (s: string | undefined) => (s ? [...new Set(s)].sort().join('') : '')
  if (norm(rawBorders) !== norm(f.borders)) return false
  const normLines = (lines: ParaFormat['borderLines']) =>
    JSON.stringify(
      (['t', 'b', 'l', 'r'] as const).map((ch) => [
        lines?.[ch]?.color ?? null,
        lines?.[ch]?.szPt ?? null,
        lines?.[ch]?.spacePt ?? null,
      ]),
    )
  return normLines(rawLines) === normLines(f.borderLines)
}

function rawTabsUnchanged(raw: string | undefined, allStops: TabStop[]): boolean {
  // display-only w:ptab mirrors and style-inherited stops are not part of w:tabs
  const stops = allStops.filter((s) => !s.rel && !s.inherited)
  const rawStops: TabStop[] = []
  if (raw) {
    const inner = raw.replace(/^<w:tabs[^>]*>/, '').replace(/<\/w:tabs>$/, '')
    for (const kid of splitXmlChildren(inner)) {
      if (kid.name !== 'w:tab') continue
      const pos = parseInt(rawAttr(kid.xml, 'w:pos') ?? '', 10)
      if (!Number.isFinite(pos)) continue
      rawStops.push({ pos, val: (rawAttr(kid.xml, 'w:val') ?? 'left') as TabStop['val'] })
      const leader = rawAttr(kid.xml, 'w:leader')
      if (leader && leader !== 'none') rawStops[rawStops.length - 1].leader = leader as never
    }
  }
  if (rawStops.length !== stops.length) return false
  const normLeader = (l?: string) => (l && l !== 'none' ? l : undefined)
  return rawStops.every(
    (r, i) =>
      r.pos === stops[i].pos &&
      r.val === stops[i].val &&
      normLeader(r.leader) === normLeader(stops[i].leader),
  )
}

function rawFramePrUnchanged(raw: string | undefined, f: ParaFormat): boolean {
  // positioned frames (P19) rebuild whenever set: comparing every attribute
  // buys nothing — the generated framePr is byte-stable already
  if (f.frame !== undefined) return raw !== undefined && raw === framePrXml(f.frame)
  const val = rawAttr(raw, 'w:dropCap')
  const rawDc =
    val === 'drop' || val === 'margin'
      ? { type: val, lines: parseInt(rawAttr(raw, 'w:lines') ?? '3', 10) || 3 }
      : undefined
  return rawDc?.type === f.dropCap?.type && rawDc?.lines === f.dropCap?.lines
}

/** True when re-parsing the raw child yields the current model value, i.e. the group was not edited */
/**
 * Same indent in two format models (twips, rounded like the emitted attributes).
 * Used when the caller knows the paragraph's parsed format: a raw w:ind whose
 * character-unit attributes (w:firstLineChars…) resolved to the model's twips
 * has no twips twin to compare against, so raw-vs-model would rebuild it and
 * lose the character unit on an unrelated format edit.
 */
function sameIndent(a: ParaFormat, b: ParaFormat): boolean {
  const norm = (v: number | undefined) => (v !== undefined ? Math.round(v) : undefined)
  return (
    norm(a.indentLeft) === norm(b.indentLeft) &&
    norm(a.indentRight) === norm(b.indentRight) &&
    norm(a.indentFirstLine) === norm(b.indentFirstLine)
  )
}

/**
 * The character-unit attributes of a rebuilt w:ind: those of `write`, and a zero for each
 * other one of `cancel`, the units the paragraph was laid out with. Word keeps preferring a
 * `*Chars` from the style chain over a twips twin (probed) — so an indent edit
 * on a paragraph in a CJK "first line 2 characters" style must write the
 * explicit `w:firstLineChars="0"` Word itself writes for pt indents, or the
 * style's character indent supersedes the edit on reload.
 */
function charIndentAttrs(
  write: CharIndents | undefined,
  cancel: CharIndents | undefined,
): string[] {
  const out: string[] = []
  const attr = (name: string, w: number | undefined, c: number | undefined) => {
    if (w) out.push(`w:${name}="${Math.round(w)}"`)
    else if (c) out.push(`w:${name}="0"`)
  }
  attr('leftChars', write?.left, cancel?.left)
  attr('rightChars', write?.right, cancel?.right)
  if (write?.hanging) attr('hangingChars', write.hanging, undefined)
  else if (write?.firstLine) attr('firstLineChars', write.firstLine, undefined)
  else if (cancel?.hanging) attr('hangingChars', undefined, cancel.hanging)
  else if (cancel?.firstLine) attr('firstLineChars', undefined, cancel.firstLine)
  return out
}

function sameSpacing(a: ParaFormat, b: ParaFormat): boolean {
  const keys = [
    'spaceBefore',
    'spaceAfter',
    'spaceBeforeAuto',
    'spaceAfterAuto',
    'lineSpacing',
    'lineRule',
    'lineRawTwips',
  ] as const
  return keys.every((k) => a[k] === b[k])
}

/**
 * The line and character units of the parsed paragraph that an edit left
 * alone: a side whose twips value is unchanged keeps its beforeLines, an
 * indent component whose twips are unchanged keeps its *Chars, so a format
 * edit elsewhere in the paragraph does not turn them into points.
 */
function withKeptUnits(format: ParaFormat, original: ParaFormat | undefined): ParaFormat {
  if (!original) return format
  const f: ParaFormat = { ...format }
  const force = original.linesInForce
  if (force) {
    // a changed side is cancelled with a zero, or a style's line value would win on reload
    const lines: NonNullable<ParaFormat['spacingLines']> = { ...f.spacingLines }
    const side = (k: 'before' | 'after', twips: 'spaceBefore' | 'spaceAfter') => {
      if (lines[k] || !force[k]) return
      lines[k] = f[twips] === original[twips] ? force[k] : 0
    }
    side('before', 'spaceBefore')
    side('after', 'spaceAfter')
    if (lines.before !== undefined || lines.after !== undefined) f.spacingLines = lines
  }
  const oc = original.charIndents
  if (oc) {
    // side by side: a side the edit set keeps its own value, the others keep the file's
    const chars: CharIndents = { ...f.indentChars }
    const firstSame = f.indentFirstLine === original.indentFirstLine
    const leftSame = f.indentLeft === original.indentLeft
    const special = chars.firstLine !== undefined || chars.hanging !== undefined
    // in Word's character mode the left edge counts the hanging indent: a new hanging
    // indent moves the twips left, not the character one
    const hangingNow = !!chars.hanging || (f.indentFirstLine ?? 0) < 0
    const leftHeld = leftSame && (firstSame || (!oc.hanging && !hangingNow))
    if (chars.right === undefined && oc.right && f.indentRight === original.indentRight)
      chars.right = oc.right
    if (chars.left === undefined && oc.left && (leftHeld || (special && hangingNow)))
      chars.left = oc.left
    if (!special && oc.hanging && firstSame && leftSame) chars.hanging = oc.hanging
    else if (!special && oc.firstLine && firstSame) chars.firstLine = oc.firstLine
    if (Object.keys(chars).length > 0) f.indentChars = chars
  }
  return f
}

function pprGroupUnchanged(
  tag: string,
  raw: string | undefined,
  f: ParaFormat,
  original?: ParaFormat,
): boolean {
  switch (tag) {
    case 'w:pageBreakBefore':
      return rawBool(raw) === !!f.pageBreakBefore
    case 'w:keepNext':
    case 'w:keepLines':
    case 'w:widowControl':
    case 'w:suppressLineNumbers':
    case 'w:contextualSpacing': {
      const field = PPR_FLAG_FIELDS[tag]
      const v = f[field]
      // model lost a flag the parsed paragraph had: the user reset it to the style
      if (v === undefined) return original?.[field] === undefined
      return raw !== undefined && rawBool(raw) === v
    }
    case 'w:bidi':
      return rawBool(raw) === !!f.bidi
    case 'w:jc': {
      const val = rawAttr(raw, 'w:val')
      let rawAlign = val ? JC_TO_ALIGN[val] : undefined
      if (f.bidi && (rawAlign === 'left' || rawAlign === 'right')) {
        rawAlign = rawAlign === 'left' ? 'right' : 'left'
      }
      return rawAlign === f.align
    }
    case 'w:spacing':
      // set in lines by this edit, also where the twips come out the same
      if (f.spacingLines) return false
      // laid out with line values (possibly from the style alone): unchanged twips mean
      // an unedited group, whatever twins the raw bytes carry
      if (original?.linesInForce && sameSpacing(original, f)) return true
      return rawSpacingUnchanged(raw, f)
    case 'w:ind':
      if (f.indentChars) return false
      if (original !== undefined) {
        if (sameIndent(original, f)) return true
        // laid out with character-unit indents (possibly from the style alone, with no
        // raw w:ind at all): the edit must rebuild so the cancel attributes get written
        if (original.charIndents) return false
      }
      return rawIndUnchanged(raw, f)
    case 'w:pBdr':
      return rawPBdrUnchanged(raw, f)
    case 'w:shd': {
      const fill = rawAttr(raw, 'w:fill')
      return (fill && fill !== 'auto' ? fill : undefined) === f.shadingFill
    }
    case 'w:tabs':
      return rawTabsUnchanged(raw, f.tabStops ?? [])
    case 'w:framePr':
      return rawFramePrUnchanged(raw, f)
    case 'w:rPr': {
      const m = raw ? /<w:sz\b[^>]*w:val="(\d+)"/.exec(raw) : null
      return (m ? parseInt(m[1], 10) : undefined) === f.emptyRunSizeHalfPoints
    }
    default:
      return false
  }
}

/**
 * Merge format-model changes into an original <w:pPr> slice. Like mergeRPrModel,
 * each managed child is compared group by group: when its raw bytes re-parse to
 * the current model value the group was not edited and keeps its original bytes,
 * so unmodeled attributes (w:firstLineChars, w:afterLines, autospacing, border
 * colors, shading patterns…) survive. Only genuinely changed groups are rebuilt
 * from the model (at their schema position) — a rebuilt w:ind is written in twips
 * and, when the paragraph was laid out with character-unit indents, carries the
 * `*Chars="0"` that cancels them, so the user's new indent wins over the CJK
 * char-unit variant Word would otherwise prefer. Everything unmanaged — keepNext,
 * paragraph-mark rPr, pPrChange revision records... — keeps its original bytes.
 * When format.tabStops is set, w:tabs is also managed (replaced or removed).
 * When format.dropCap is set, w:framePr is also managed.
 * `original` is the paragraph's parsed format when the caller has it: an indent
 * equal to it keeps its raw bytes even when those bytes carry no twips twin
 * (character-unit indents resolved at parse time), and its `charIndents` say
 * which cancel attributes an indent edit has to write.
 */
export function mergePPrFormat(
  rawPPr: string,
  format: ParaFormat | undefined,
  original?: ParaFormat,
): string {
  const open = /^<w:pPr(?: [^>]*)?>/.exec(rawPPr)?.[0]
  const edited = format
  const fresh = formatPPrChildren(format && withKeptUnits(format, original))
  // an indent edit on a paragraph laid out with character-unit indents: the
  // rebuild also cancels the ones it does not keep (`w:firstLineChars="0"`…), or
  // Word — and this parser — would keep resolving them over the new twips value
  if (original?.charIndents && !sameIndent(original, format ?? {})) {
    const cancel = charIndentAttrs(undefined, original.charIndents).filter(
      (a) => !fresh.some((c) => c.name === 'w:ind' && c.xml.includes(a.split('=')[0] + '=')),
    )
    const at = fresh.findIndex((c) => c.name === 'w:ind')
    if (cancel.length > 0) {
      const xml =
        at === -1
          ? `<w:ind ${cancel.join(' ')}/>`
          : fresh[at].xml.replace(/\/>$/, ` ${cancel.join(' ')}/>`)
      if (at === -1) fresh.push({ name: 'w:ind', xml })
      else fresh[at] = { name: 'w:ind', xml }
    }
  }
  if (!open) {
    // '<w:pPr/>' or unrecognized: rebuild from the format model alone, in schema order
    // (formatPPrChildren emits by concern, and CT_PPr order is not optional)
    const sorted = [...fresh].sort(
      (a, b) => PPR_CHILD_ORDER.indexOf(a.name) - PPR_CHILD_ORDER.indexOf(b.name),
    )
    return sorted.length > 0 ? `<w:pPr>${sorted.map((c) => c.xml).join('')}</w:pPr>` : ''
  }
  const inner = rawPPr.slice(open.length, rawPPr.length - '</w:pPr>'.length)
  // build set of managed tags for this format (base + conditional)
  const managedTags = new Set(FORMAT_MANAGED_TAGS)
  if (format?.tabStops !== undefined) managedTags.add('w:tabs')
  for (const tag of PPR_FLAG_TAGS) {
    const field = PPR_FLAG_FIELDS[tag]
    if (format?.[field] !== undefined || original?.[field] !== undefined) managedTags.add(tag)
  }
  if (format?.dropCap !== undefined || format?.frame !== undefined) managedTags.add('w:framePr')
  if (format?.textDirection !== undefined) managedTags.add('w:textDirection')
  // only when the model carries a size: otherwise the paragraph-mark rPr stays unmanaged
  if (format?.emptyRunSizeHalfPoints !== undefined) managedTags.add('w:rPr')
  const rawChildren = splitXmlChildren(inner)
  const rawOf = (tag: string) => rawChildren.find((c) => c.name === tag)?.xml
  const rebuilt = new Set(
    [...managedTags].filter((tag) => !pprGroupUnchanged(tag, rawOf(tag), edited ?? {}, original)),
  )
  const rank = (n: string) => PPR_CHILD_ORDER.indexOf(n)
  // the interleave below walks freshOut once with a monotonic index, so it has to arrive in
  // schema order; formatPPrChildren emits by concern and leaves framePr and tabs until last
  const freshOut = fresh
    .filter((c) => rebuilt.has(c.name))
    .sort((a, b) => rank(a.name) - rank(b.name))
  const kept = rawChildren.filter((c) => !rebuilt.has(c.name))
  const parts: string[] = []
  let fi = 0
  let prevRank = -1
  for (const child of kept) {
    const own = rank(child.name)
    const effective = own === -1 ? prevRank : Math.max(own, prevRank)
    while (fi < freshOut.length && rank(freshOut[fi].name) < effective)
      parts.push(freshOut[fi++].xml)
    parts.push(child.xml)
    prevRank = effective
  }
  while (fi < freshOut.length) parts.push(freshOut[fi++].xml)
  if (parts.length === 0) return ''
  return `${open}${parts.join('')}</w:pPr>`
}

/**
 * Strip <w:pPrChange>...</w:pPrChange> from a raw <w:pPr> slice.
 * Used when the editor accepts or rejects a paragraph-property revision,
 * so the saved file no longer contains the pPrChange record.
 */
export function stripPPrChange(rawPPr: string): string {
  // pPrChange nests a <w:pPr> inside it, so we need depth-aware removal.
  // Pattern: <w:pPrChange ...> ... </w:pPrChange>
  const start = rawPPr.indexOf('<w:pPrChange')
  if (start === -1) return rawPPr
  const end = rawPPr.indexOf('</w:pPrChange>', start)
  if (end === -1) return rawPPr
  return rawPPr.slice(0, start) + rawPPr.slice(end + '</w:pPrChange>'.length)
}

/** Build a pPrChange child from the editor's JSON snapshot of the previous properties. */
function revisionPPrChangeXml(changeJson: string): string | null {
  let change: Record<string, unknown>
  try {
    change = JSON.parse(changeJson) as Record<string, unknown>
  } catch {
    return null
  }
  const old = (change.old ?? {}) as Record<string, unknown>
  const oldFormat = (old.format && typeof old.format === 'object' ? old.format : old) as ParaFormat
  const children: PPrChild[] = []
  if (old.styleId) {
    children.push({
      name: 'w:pStyle',
      xml: `<w:pStyle w:val="${escapeXmlAttr(String(old.styleId))}"/>`,
    })
  }
  if (old.type === 'docListItem' && old.numId) {
    const ilvl = Math.min(Math.max(Number(old.ilvl) || 0, 0), 8)
    children.push({
      name: 'w:numPr',
      xml: `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${escapeXmlAttr(String(old.numId))}"/></w:numPr>`,
    })
  }
  children.push(...formatPPrChildren(oldFormat))
  children.sort((a, b) => PPR_CHILD_ORDER.indexOf(a.name) - PPR_CHILD_ORDER.indexOf(b.name))
  const attrs =
    ` w:id="${escapeXmlAttr(change.id == null ? nextRevisionId() : String(change.id))}"` +
    ` w:author="${escapeXmlAttr(String(change.author ?? ''))}"` +
    (change.date ? ` w:date="${escapeXmlAttr(String(change.date))}"` : '')
  return `<w:pPrChange${attrs}><w:pPr>${children.map((child) => child.xml).join('')}</w:pPr></w:pPrChange>`
}

/**
 * Insert or replace the live paragraph-property revision in a raw pPr slice.
 * The revision is last in CT_PPr schema order.
 */
export function setPPrChange(rawPPr: string, changeJson: string): string {
  const change = revisionPPrChangeXml(changeJson)
  if (!change) return rawPPr
  const clean = stripPPrChange(rawPPr)
  if (!clean || clean === '<w:pPr/>') return `<w:pPr>${change}</w:pPr>`
  const close = clean.lastIndexOf('</w:pPr>')
  if (close === -1) return `<w:pPr>${change}</w:pPr>`
  return `${clean.slice(0, close)}${change}${clean.slice(close)}`
}

/**
 * Generate an OOXML <w:p> fragment for an edited/new block.
 * Only references styles that already exist in the original document, so the
 * patched file never needs styles.xml modifications. When `rawPPr` is set the
 * paragraph properties pass through byte-identical instead of being rebuilt.
 */
export function generateParagraphXml(block: GeneratedBlock, ctx: GenerateContext): string {
  const crossStarts = (block.commentStarts ?? [])
    .map((id) => `<w:commentRangeStart w:id="${escapeXmlAttr(id)}"/>`)
    .join('')
  const crossEnds = (block.commentEnds ?? [])
    .map(
      (id) =>
        `<w:commentRangeEnd w:id="${escapeXmlAttr(id)}"/>` +
        `<w:r><w:commentReference w:id="${escapeXmlAttr(id)}"/></w:r>`,
    )
    .join('')
  // Word's REF returns the text a bookmark encloses: the paragraph, or a user bookmark on a
  // caption its label and number (up to the end of its first visible SEQ field), as Word's
  // own caption bookmarks. Word's _Toc/_Ref bookmarks keep the whole paragraph.
  const bookmark = (name: string) => {
    const id = ctx.allocateBookmarkId?.(name) ?? ++standaloneBookmarkSeq
    return {
      start: `<w:bookmarkStart w:id="${id}" w:name="${escapeXmlAttr(name)}"/>`,
      end: `<w:bookmarkEnd w:id="${id}"/>`,
    }
  }
  const hidden = (block.hiddenBookmarks ?? []).map(bookmark)
  const user = (block.bookmarks ?? []).map(bookmark)
  const runs = block.runs
  const seq = runs.findIndex((r) => /^\s*SEQ\b(?!.*\\h\b)/i.test(r.instrField ?? ''))
  let last = runs.length - 1
  if (seq >= 0) {
    last = seq
    while (last + 1 < runs.length && runs[last + 1]!.instrField === runs[seq]!.instrField) last++
  }
  const userEnds = user.map((b) => b.end).join('')
  const content =
    [...hidden, ...user].map((b) => b.start).join('') +
    crossStarts +
    generateRunsXml(
      runs,
      ctx,
      last < runs.length - 1 ? { index: last, xml: userEnds } : undefined,
    ) +
    (last < runs.length - 1 ? '' : userEnds) +
    hidden.map((b) => b.end).join('') +
    crossEnds
  if (block.rawPPr !== undefined) return `<w:p>${block.rawPPr}${content}</w:p>`

  const children: PPrChild[] = []
  let styleId: string | undefined
  if (block.type === 'heading') {
    const level = Math.min(Math.max(block.level ?? 1, 1), 9)
    if (block.outlineOnly) {
      styleId = block.styleId
      children.push({ name: 'w:outlineLvl', xml: `<w:outlineLvl w:val="${level - 1}"/>` })
    } else styleId = block.styleId ?? ctx.headingStyleIds.get(level)
  } else if (block.type === 'listItem') {
    styleId = block.styleId ?? ctx.listParagraphStyleId
  } else {
    styleId = block.styleId
  }
  if (styleId)
    children.push({ name: 'w:pStyle', xml: `<w:pStyle w:val="${escapeXmlAttr(styleId)}"/>` })
  if (block.type === 'listItem' && block.list) {
    const ilvl = Math.min(Math.max(block.list.ilvl, 0), 8)
    children.push({
      name: 'w:numPr',
      xml: `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${escapeXmlAttr(block.list.numId)}"/></w:numPr>`,
    })
  }
  children.push(...formatPPrChildren(block.format))
  if (block.sectPr) children.push({ name: 'w:sectPr', xml: block.sectPr })
  if (block.pPrChange) {
    const revision = revisionPPrChangeXml(block.pPrChange)
    if (revision) children.push({ name: 'w:pPrChange', xml: revision })
  }
  children.sort((a, b) => PPR_CHILD_ORDER.indexOf(a.name) - PPR_CHILD_ORDER.indexOf(b.name))
  const pPr = children.length > 0 ? `<w:pPr>${children.map((c) => c.xml).join('')}</w:pPr>` : ''
  return `<w:p>${setMarkRevisions(pPr, block)}${content}</w:p>`
}

/**
 * Fallback id source for a caller that has no document to coordinate with: a
 * counter, so ids stay unique among themselves. A hash of the name cannot do
 * that job: w:id is unique per part, the hash space overlaps the small ids
 * Word itself hands out, and two names collide by birthday at a few tens of
 * thousands of bookmarks — after which Word mis-pairs the bookmarks and a
 * cross-reference lands on the wrong target.
 */
let standaloneBookmarkSeq = 0

export interface TableGenOptions {
  /**
   * Style the first row as a header: light shading plus an empty bold run.
   * The bold run matters because patchTableCellTexts reuses the first run's
   * rPr when it fills in cell texts, so header texts come out bold.
   */
  headerRow?: boolean
}

/** shading fill used for generated table header rows (hex without '#') */
export const TABLE_HEADER_FILL = 'F2F2F2'

/** CT_TcPr child schema order (modeled subset + relative positions of common unmodeled items) */
const TCPR_ORDER = [
  'w:cnfStyle',
  'w:tcW',
  'w:gridSpan',
  'w:hMerge',
  'w:vMerge',
  'w:tcBorders',
  'w:shd',
  'w:noWrap',
  'w:tcMar',
  'w:textDirection',
  'w:tcFitText',
  'w:vAlign',
  'w:hideMark',
]

/** Replace/insert/delete a tcPr child in schema order (xml=null deletes) */
function setTcPrChild(children: PPrChild[], name: string, xml: string | null): void {
  const idx = children.findIndex((c) => c.name === name)
  if (xml === null) {
    if (idx >= 0) children.splice(idx, 1)
    return
  }
  if (idx >= 0) {
    children[idx] = { name, xml }
    return
  }
  const orderIdx = TCPR_ORDER.indexOf(name)
  let insertAt = children.length
  for (let i = 0; i < children.length; i++) {
    const oi = TCPR_ORDER.indexOf(children[i].name)
    if (oi >= 0 && orderIdx >= 0 && oi > orderIdx) {
      insertAt = i
      break
    }
  }
  children.splice(insertAt, 0, { name, xml })
}

function cellBordersXml(borders: NonNullable<TableCell['borders']>): string {
  const side = (name: 'top' | 'left' | 'bottom' | 'right' | 'tl2br' | 'tr2bl') => {
    const b = borders[name]
    if (!b) return ''
    const sz =
      b.style === 'none' || b.style === 'nil' ? '' : ` w:sz="${b.szEighths ?? 4}" w:space="0"`
    const color =
      b.style === 'none' || b.style === 'nil'
        ? ''
        : ` w:color="${escapeXmlAttr(b.color ?? 'auto')}"`
    return `<w:${name} w:val="${escapeXmlAttr(b.style)}"${sz}${color}/>`
  }
  // CT_TcBorders is a sequence: top, left, bottom, right, tl2br, tr2bl
  return `<w:tcBorders>${side('top')}${side('left')}${side('bottom')}${side('right')}${side('tl2br')}${side('tr2bl')}</w:tcBorders>`
}

/** w:tcMar / w:tblCellMar with only the declared sides; null when nothing is declared */
function cellMarginsXml(tag: string, margins: CellMargins | undefined): string | null {
  const sides = (['top', 'left', 'bottom', 'right'] as const)
    .filter((side) => margins?.[side] != null)
    .map((side) => `<w:${side} w:w="${Math.max(0, Math.round(margins![side]!))}" w:type="dxa"/>`)
  return sides.length ? `<${tag}>${sides.join('')}</${tag}>` : null
}

/** colSpan arrives from parsed files/ops models: Infinity would emit
 *  w:val="Infinity" and blow up the grid build (Array.from({length: Infinity})
 *  throws). Clamp to 1..1000 at every emit site. */
function cellSpan(cell: TableCell): number {
  // colSpan arrives from parsed files/ops models as a number, but XML attr
  // plumbing can leave a numeric string behind: coerce before validating.
  const span = Number(cell.colSpan ?? 1)
  if (!Number.isFinite(span)) return 1
  return Math.min(Math.max(1, Math.floor(span)), 1000)
}

function tableCellXml(
  cell: TableCell,
  width: number,
  verticalMerge?: 'restart' | 'continue',
): string {
  // Surgical rawTcPr patch: modeled children are replaced/inserted in schema order;
  // unmodeled ones (tcMar/textDirection/noWrap…) keep their original bytes
  const rawInner = cell.rawTcPr
    ? cell.rawTcPr.replace(/^<w:tcPr(?:\s[^>]*)?>/, '').replace(/<\/w:tcPr>$/, '')
    : ''
  const children: PPrChild[] =
    cell.rawTcPr && cell.rawTcPr.endsWith('</w:tcPr>') ? splitXmlChildren(rawInner) : []
  setTcPrChild(children, 'w:tcW', `<w:tcW w:w="${width}" w:type="dxa"/>`)
  const span = cellSpan(cell)
  setTcPrChild(children, 'w:gridSpan', span > 1 ? `<w:gridSpan w:val="${span}"/>` : null)
  const merge = verticalMerge ?? cell.vMerge
  setTcPrChild(
    children,
    'w:vMerge',
    merge === 'restart'
      ? '<w:vMerge w:val="restart"/>'
      : merge === 'continue'
        ? '<w:vMerge/>'
        : null,
  )
  // With borders unmodeled (undefined), leave the raw tcBorders alone; clearing borders
  // uses explicit none
  if (cell.borders) setTcPrChild(children, 'w:tcBorders', cellBordersXml(cell.borders))
  setTcPrChild(
    children,
    'w:shd',
    cell.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXmlAttr(cell.fill)}"/>` : null,
  )
  setTcPrChild(
    children,
    'w:vAlign',
    cell.vAlign && cell.vAlign !== 'top' ? `<w:vAlign w:val="${cell.vAlign}"/>` : null,
  )
  if (cell.tcPrEdited) {
    setTcPrChild(
      children,
      'w:textDirection',
      cell.textDirection && cell.textDirection !== 'lrTb'
        ? `<w:textDirection w:val="${cell.textDirection}"/>`
        : null,
    )
    setTcPrChild(children, 'w:tcMar', cellMarginsXml('w:tcMar', cell.cellMarTwips))
    setTcPrChild(children, 'w:noWrap', cell.noWrap ? '<w:noWrap/>' : null)
  }
  const tcPr = children.map((c) => c.xml)
  const paragraphs = cell.richParas?.length
    ? cell.richParas
    : (cell.paras.length > 0 ? cell.paras : ['']).map((text) => ({
        align: cell.align,
        runs: text === '' ? [] : [{ text, bold: cell.bold, color: cell.color }],
      }))
  const paraXmls = paragraphs.map((paragraph) => {
    const list = 'list' in paragraph ? paragraph.list : undefined
    const numPr = list
      ? `<w:numPr><w:ilvl w:val="${list.ilvl}"/><w:numId w:val="${escapeXmlAttr(list.numId)}"/></w:numPr>`
      : ''
    // no cell.align fallback here: it is a display aggregate of the paragraphs' own
    // jc values, and writing it back would stamp w:jc into paragraphs that never had one
    // (rich paragraphs carry their own align; the plain-paras fallback above sets it).
    // The parsed format, not just w:jc: hand-building the pPr here dropped w:bidi and
    // discarded every other paragraph property the model carries.
    const pStyle =
      'styleId' in paragraph && paragraph.styleId
        ? `<w:pStyle w:val="${escapeXmlAttr(paragraph.styleId)}"/>`
        : ''
    const pPr = mergePPrFormat(`<w:pPr>${pStyle}${numPr}</w:pPr>`, paragraph)
    return `<w:p>${pPr}${runsXml(paragraph.runs, null)}</w:p>`
  })
  // nested tables are regenerated from the model at their paragraph anchors (reverse
  // insertion keeps anchor indexes valid); OOXML requires tc to end with w:p
  const nested = cell.nestedTables ?? []
  const items = paraXmls.map((xml) => ({ tbl: false, xml }))
  for (let i = nested.length - 1; i >= 0; i--) {
    const at = Math.min(cell.nestedTableAnchors?.[i] ?? paraXmls.length, paraXmls.length)
    items.splice(at, 0, { tbl: true, xml: generateTableModelXml(nested[i]) })
  }
  const tail = items.length === 0 || items[items.length - 1].tbl ? '<w:p/>' : ''
  const content = items.map((item) => item.xml).join('')
  return `<w:tc><w:tcPr>${tcPr.join('')}</w:tcPr>${content}${tail}</w:tc>`
}

/**
 * Generate a complete table from the editable display model. This is used only
 * after structural edits; untouched tables and text-only edits keep their
 * original XML through the byte-preserving patch paths.
 */
const TBL_PR_ORDER = [
  'w:tblStyle',
  'w:tblpPr',
  'w:tblOverlap',
  'w:bidiVisual',
  'w:tblStyleRowBandSize',
  'w:tblStyleColBandSize',
  'w:tblW',
  'w:jc',
  'w:tblCellSpacing',
  'w:tblInd',
  'w:tblBorders',
  'w:shd',
  'w:tblLayout',
  'w:tblCellMar',
  'w:tblLook',
  'w:tblCaption',
  'w:tblDescription',
  'w:tblPrChange',
] as const

/** Replace/remove/insert one tblPr child while keeping the OOXML schema order. */
function setTblPrChild(tblPr: string, name: string, xml: string | null): string {
  const selfClosing = /^<w:tblPr(?:\s[^>]*)?\/>$/.test(tblPr)
  const open = selfClosing ? tblPr.replace(/\/>$/, '>') : /^<w:tblPr(?:\s[^>]*)?>/.exec(tblPr)?.[0]
  if (!open) return tblPr
  const inner = selfClosing ? '' : tblPr.slice(open.length, tblPr.lastIndexOf('</w:tblPr>'))
  const children = splitXmlChildren(inner).filter((child) => child.name !== name)
  if (xml) {
    const order = TBL_PR_ORDER.indexOf(name as (typeof TBL_PR_ORDER)[number])
    const at = children.findIndex((child) => {
      const childOrder = TBL_PR_ORDER.indexOf(child.name as (typeof TBL_PR_ORDER)[number])
      return order >= 0 && childOrder >= 0 && childOrder > order
    })
    children.splice(at < 0 ? children.length : at, 0, { name, xml })
  }
  return `${open}${children.map((child) => child.xml).join('')}</w:tblPr>`
}

function tableLookXml(look: NonNullable<TableModel['tableLook']>): string {
  const val =
    (look.firstRow ? 0x20 : 0) |
    (look.lastRow ? 0x40 : 0) |
    (look.firstColumn ? 0x80 : 0) |
    (look.lastColumn ? 0x100 : 0) |
    (look.bandedRows ? 0 : 0x200) |
    (look.bandedColumns ? 0 : 0x400)
  return (
    `<w:tblLook w:val="${val.toString(16).toUpperCase().padStart(4, '0')}"` +
    ` w:firstRow="${look.firstRow ? 1 : 0}" w:lastRow="${look.lastRow ? 1 : 0}"` +
    ` w:firstColumn="${look.firstColumn ? 1 : 0}" w:lastColumn="${look.lastColumn ? 1 : 0}"` +
    ` w:noHBand="${look.bandedRows ? 0 : 1}" w:noVBand="${look.bandedColumns ? 0 : 1}"/>`
  )
}

export function generateTableModelXml(model: TableModel, originalTableXml?: string): string {
  // the widest row decides the column count; folding it in a loop keeps the
  // argument count off the call (a spread here blew the stack past ~125k rows)
  let columnCount = Math.max(1, model.colWidthsPct?.length ?? 0)
  for (const row of model.rows) {
    const span = row.reduce((sum, cell) => sum + cellSpan(cell), 0)
    if (span > columnCount) columnCount = span
  }
  const percentages =
    model.colWidthsPct?.length === columnCount
      ? model.colWidthsPct
      : Array.from({ length: columnCount }, () => 100 / columnCount)
  const totalPct = percentages.reduce((sum, value) => sum + value, 0) || 100
  const widths =
    model.colWidthsTwips?.length === columnCount
      ? model.colWidthsTwips.map((value) => Math.max(1, Math.round(value)))
      : percentages.map((value) => Math.max(1, Math.round((value / totalPct) * 9360)))
  const totalWidth = widths.reduce((sum, value) => sum + value, 0)
  const border = (name: string) => `<w:${name} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`
  const sides = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'] as const
  // model borders (e.g. 'none' for borderless source tables) win over the
  // self-contained single-line default
  const borders =
    '<w:tblBorders>' +
    sides
      .map((name) => {
        const b = model.borders?.[name]
        if (!b) return model.borders ? '' : border(name)
        return (
          `<w:${name} w:val="${escapeXmlAttr(b.style)}"` +
          (b.szEighths != null ? ` w:sz="${Math.round(b.szEighths)}"` : '') +
          ` w:space="0" w:color="${escapeXmlAttr(b.color ?? 'auto')}"/>`
        )
      })
      .join('') +
    '</w:tblBorders>'
  const marSides = ['top', 'left', 'bottom', 'right'] as const
  const cellMar = model.cellMarTwips
    ? '<w:tblCellMar>' +
      marSides
        .map((name) => {
          const w = model.cellMarTwips?.[name]
          return w != null ? `<w:${name} w:w="${Math.round(w)}" w:type="dxa"/>` : ''
        })
        .join('') +
      '</w:tblCellMar>'
    : ''
  const grid = `<w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${width}"/>`).join('')}</w:tblGrid>`
  const keptRows =
    originalTableXml && model.keepRows?.some((k) => k !== null)
      ? xmlSegments(originalTableXml, 'w:tr', 0, originalTableXml.length).map((seg) =>
          originalTableXml.slice(seg.start, seg.end),
        )
      : []
  const rows = model.rows
    .map((row, ri) => {
      const kept = model.keepRows?.[ri]
      if (kept != null && keptRows[kept]) return keptRows[kept]
      let gridColumn = 0
      const cells: string[] = []
      // gridGap placeholders are the display stand-ins for w:gridBefore/w:gridAfter:
      // they advance the grid but are never written as w:tc
      const edges = { before: 0, wBefore: 0, after: 0, wAfter: 0 }
      for (const cell of row) {
        const span = cellSpan(cell)
        const width = widths
          .slice(gridColumn, gridColumn + span)
          .reduce((sum, value) => sum + value, 0)
        gridColumn += span
        if (cell.gridGap) {
          if (cells.length === 0) {
            edges.before += span
            edges.wBefore += width
          } else {
            edges.after += span
            edges.wAfter += width
          }
          continue
        }
        cells.push(tableCellXml(cell, width))
      }
      // trPr: original bytes passed through (tblHeader/cantSplit etc.); row height is
      // replaced/inserted/removed per the model
      let trPr = model.rawTrPrs?.[ri] ?? ''
      if (trPr && !trPr.endsWith('</w:trPr>')) trPr = ''
      // set aside, so the edits below cannot land in the older w:trPr it holds
      const tracked = firstElement(trPr, 'w:trPrChange')
      trPr = trPr.replace(tracked, '')
      // a row the editor tracked has no id yet (docs-core revisions.ts)
      trPr = trPr.replace(
        /<w:(?:ins|del)(?![^>]*\bw:id=)(?=[\s/>])/g,
        (tag) => `${tag} w:id="${nextRevisionId()}"`,
      )
      // the placeholders are the truth for the grid edges: stale raw edge tags go, the
      // computed ones lead the trPr (CT_TrPr order: cnfStyle, divId, gridBefore, gridAfter, wBefore, wAfter, …)
      trPr = trPr.replace(/<w:(?:gridBefore|gridAfter|wBefore|wAfter)\b[^>]*\/>/g, '')
      if (edges.before > 0 || edges.after > 0) {
        const edgeXml =
          (edges.before > 0 ? `<w:gridBefore w:val="${edges.before}"/>` : '') +
          (edges.after > 0 ? `<w:gridAfter w:val="${edges.after}"/>` : '') +
          (edges.before > 0 ? `<w:wBefore w:w="${edges.wBefore}" w:type="dxa"/>` : '') +
          (edges.after > 0 ? `<w:wAfter w:w="${edges.wAfter}" w:type="dxa"/>` : '')
        if (!trPr) trPr = `<w:trPr>${edgeXml}</w:trPr>`
        else {
          const head =
            /^<w:trPr(?:\s[^>]*)?>(?:<w:cnfStyle\b[^>]*\/>)?(?:<w:divId\b[^>]*\/>)?/.exec(trPr)!
          trPr = trPr.slice(0, head[0].length) + edgeXml + trPr.slice(head[0].length)
        }
      } else if (/^<w:trPr(?:\s[^>]*)?>\s*<\/w:trPr>$/.test(trPr)) {
        trPr = ''
      }
      const repeatHeader = model.repeatHeaderRows?.[ri]
      if (repeatHeader !== null && repeatHeader !== undefined) {
        trPr = trPr.replace(/<w:tblHeader(?:\s[^>]*)?\/>/g, '')
        if (repeatHeader) {
          const tag = '<w:tblHeader/>'
          trPr = trPr ? trPr.replace('</w:trPr>', `${tag}</w:trPr>`) : `<w:trPr>${tag}</w:trPr>`
        } else if (/^<w:trPr(?:\s[^>]*)?>\s*<\/w:trPr>$/.test(trPr)) {
          trPr = ''
        }
      }
      const cantSplit = model.rowCantSplit?.[ri]
      if (cantSplit !== null && cantSplit !== undefined) {
        trPr = trPr.replace(/<w:cantSplit(?:\s[^>]*)?\/>/g, '')
        if (cantSplit) {
          // CT_TrPr: cantSplit precedes trHeight and tblHeader
          const tag = '<w:cantSplit/>'
          const at = trPr.search(/<w:trHeight\b|<w:tblHeader\b|<\/w:trPr>/)
          trPr = trPr ? trPr.slice(0, at) + tag + trPr.slice(at) : `<w:trPr>${tag}</w:trPr>`
        } else if (/^<w:trPr(?:\s[^>]*)?>\s*<\/w:trPr>$/.test(trPr)) {
          trPr = ''
        }
      }
      const h = model.rowHeightsTwips?.[ri]
      if (h != null && h > 0) {
        const rule = model.rowHeightRules?.[ri] === 'exact' ? 'exact' : 'atLeast'
        const tag = `<w:trHeight w:val="${Math.round(h)}" w:hRule="${rule}"/>`
        if (!trPr) trPr = `<w:trPr>${tag}</w:trPr>`
        else if (/<w:trHeight[^>]*\/>/.test(trPr)) trPr = trPr.replace(/<w:trHeight[^>]*\/>/, tag)
        else trPr = trPr.replace('</w:trPr>', `${tag}</w:trPr>`)
      } else if (trPr) {
        trPr = trPr.replace(/<w:trHeight[^>]*\/>/, '')
        if (/^<w:trPr(?:\s[^>]*)?>\s*<\/w:trPr>$/.test(trPr)) trPr = ''
      }
      if (tracked) trPr = `${trPr.slice(0, -'</w:trPr>'.length) || '<w:trPr>'}${tracked}</w:trPr>`
      return `<w:tr>${trPr}${cells.join('')}</w:tr>`
    })
    .join('')
  const originalTblPr = firstElement(originalTableXml ?? '', 'w:tblPr') || undefined
  const tblInd =
    model.indentTwips && Math.round(model.indentTwips) !== 0
      ? `<w:tblInd w:w="${Math.round(model.indentTwips)}" w:type="dxa"/>`
      : ''
  let tblPr =
    originalTblPr ??
    `<w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/>${tblInd}${borders}</w:tblPr>`
  // Table style reference: '' = remove, non-empty = replace/insert (tblStyle is the
  // first tblPr child)
  if (model.tblStyleId !== undefined) {
    tblPr = setTblPrChild(
      tblPr,
      'w:tblStyle',
      model.tblStyleId === '' ? null : `<w:tblStyle w:val="${escapeXmlAttr(model.tblStyleId)}"/>`,
    )
  }
  // Floating positioning + wrapping. null explicitly returns the table to the
  // text flow; undefined leaves an imported tblpPr byte-for-byte intact.
  const requestedFloatSide =
    model.floatSide === undefined && model.floatPos
      ? model.floatPos.xTwips > 4680
        ? 'right'
        : 'left'
      : model.floatSide
  if (requestedFloatSide !== undefined || (!originalTblPr && model.floatPos)) {
    if (!requestedFloatSide) {
      tblPr = setTblPrChild(tblPr, 'w:tblpPr', null)
      tblPr = setTblPrChild(tblPr, 'w:tblOverlap', null)
    } else {
      const pos = model.floatPos ?? {
        xTwips: requestedFloatSide === 'right' ? Math.max(0, 9360 - totalWidth) : 0,
        yTwips: 0,
      }
      const distance = pos.distanceTwips ?? {}
      const attr = (name: string, value: number | undefined) =>
        value == null ? '' : ` w:${name}="${Math.max(0, Math.round(value))}"`
      const tag =
        `<w:tblpPr${attr('leftFromText', distance.left)}${attr('rightFromText', distance.right)}` +
        `${attr('topFromText', distance.top)}${attr('bottomFromText', distance.bottom)}` +
        ` w:vertAnchor="${pos.vertAnchor ?? 'page'}"` +
        ` w:horzAnchor="${pos.horzAnchor ?? 'page'}"` +
        ` w:tblpX="${Math.round(pos.xTwips)}" w:tblpY="${Math.round(pos.yTwips)}"/>`
      tblPr = setTblPrChild(tblPr, 'w:tblpPr', tag)
      tblPr = setTblPrChild(tblPr, 'w:tblOverlap', '<w:tblOverlap w:val="overlap"/>')
    }
  }
  const effectiveAutoFit =
    model.autoFit ?? (!originalTblPr ? (model.autoLayout ? 'contents' : 'fixed') : null)
  if (effectiveAutoFit) {
    tblPr = setTblPrChild(
      tblPr,
      'w:tblW',
      effectiveAutoFit === 'window'
        ? '<w:tblW w:w="5000" w:type="pct"/>'
        : effectiveAutoFit === 'contents'
          ? '<w:tblW w:w="0" w:type="auto"/>'
          : `<w:tblW w:w="${totalWidth}" w:type="dxa"/>`,
    )
    tblPr = setTblPrChild(
      tblPr,
      'w:tblLayout',
      `<w:tblLayout w:type="${effectiveAutoFit === 'fixed' ? 'fixed' : 'autofit'}"/>`,
    )
  }
  if (model.cellMarTwips !== undefined) {
    tblPr = setTblPrChild(tblPr, 'w:tblCellMar', cellMar || null)
  }
  if (model.tableLook) {
    tblPr = setTblPrChild(tblPr, 'w:tblLook', tableLookXml(model.tableLook))
  } else if (model.tblStyleId && !/<w:tblLook[\s/>]/.test(tblPr)) {
    tblPr = setTblPrChild(
      tblPr,
      'w:tblLook',
      tableLookXml({
        firstRow: true,
        lastRow: false,
        firstColumn: true,
        lastColumn: false,
        bandedRows: true,
        bandedColumns: false,
      }),
    )
  }
  // Table alignment (w:jc): explicit align replaces/removes the original;
  // undefined keeps whatever the original tblPr carried
  if (model.align) {
    tblPr = setTblPrChild(
      tblPr,
      'w:jc',
      model.align === 'left' ? null : `<w:jc w:val="${model.align}"/>`,
    )
  }
  if (model.caption !== undefined) {
    tblPr = setTblPrChild(
      tblPr,
      'w:tblCaption',
      model.caption ? `<w:tblCaption w:val="${escapeXmlAttr(model.caption)}"/>` : null,
    )
  }
  if (model.description !== undefined) {
    tblPr = setTblPrChild(
      tblPr,
      'w:tblDescription',
      model.description ? `<w:tblDescription w:val="${escapeXmlAttr(model.description)}"/>` : null,
    )
  }
  return `<w:tbl>${tblPr}${grid}${rows}</w:tbl>`
}

/**
 * Generate a self-contained w:tbl fragment (inline borders, no style reference),
 * so the patched file never needs styles.xml modifications.
 */
export function generateTableXml(rows: number, cols: number, opts: TableGenOptions = {}): string {
  const safeRows = Math.min(Math.max(rows, 1), 50)
  const safeCols = Math.min(Math.max(cols, 1), 20)
  const totalWidth = 9360 // 6.5in content width on US Letter
  const colWidth = Math.floor(totalWidth / safeCols)
  const border = (name: string) => `<w:${name} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`
  const borders =
    '<w:tblBorders>' +
    ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('') +
    '</w:tblBorders>'
  const grid = `<w:tblGrid>${`<w:gridCol w:w="${colWidth}"/>`.repeat(safeCols)}</w:tblGrid>`
  const cell = (header: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/>` +
    (header ? `<w:shd w:val="clear" w:color="auto" w:fill="${TABLE_HEADER_FILL}"/>` : '') +
    '</w:tcPr>' +
    (header ? '<w:p><w:r><w:rPr><w:b/></w:rPr></w:r></w:p>' : '<w:p/>') +
    '</w:tc>'
  const row = (header: boolean) => `<w:tr>${cell(header).repeat(safeCols)}</w:tr>`
  const body = opts.headerRow
    ? row(true) + row(false).repeat(Math.max(safeRows - 1, 0))
    : row(false).repeat(safeRows)
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${totalWidth}" w:type="dxa"/>${borders}` +
    `<w:tblLayout w:type="fixed"/></w:tblPr>${grid}${body}</w:tbl>` +
    // Word requires a paragraph after a table before another table/sectPr;
    // an empty trailing paragraph keeps the body valid in every position.
    '<w:p/>'
  )
}

export interface TocEntry {
  /** heading level 1-9 */
  level: number
  text: string
  /** page number computed by real pagination (cached text; begin is dirty, so Word still recalculates on open) */
  pageNo?: number
}

/**
 * Generate a real TOC field as one w:p fragment per line. The begin fldChar is
 * marked dirty so Word recalculates entries and page numbers on open; the
 * static entry texts serve as the visible result until then.
 */
export function generateTocFieldXml(
  entries: TocEntry[],
  /** the instruction and the w:tab of the field these lines replace */
  field?: { instruction: string; tab?: string },
): string[] {
  if (entries.length === 0) return []
  // three levels as Word's own, so that a deeper heading written later is listed too
  let deepest = 3
  for (const entry of entries) {
    if (entry.level > deepest) deepest = entry.level
  }
  const maxLevel = Math.min(deepest, 9)
  const instruction = field?.instruction ?? ` TOC \\o "1-${maxLevel}" \\h \\z \\u `
  const tab = field?.tab ?? '<w:tab w:val="right" w:leader="dot" w:pos="9350"/>'
  const pPr = (level: number) =>
    `<w:pPr><w:pStyle w:val="TOC${Math.min(Math.max(level, 1), 9)}"/>` +
    (tab && `<w:tabs>${tab}</w:tabs>`) +
    '<w:rPr><w:noProof/></w:rPr></w:pPr>'
  const entryRuns = (text: string, pageNo?: number) =>
    `<w:r><w:rPr><w:noProof/></w:rPr><w:t xml:space="preserve">${escapeXmlText(text)}</w:t></w:r>` +
    '<w:r><w:rPr><w:noProof/></w:rPr><w:tab/></w:r>' +
    (pageNo !== undefined ? `<w:r><w:rPr><w:noProof/></w:rPr><w:t>${pageNo}</w:t></w:r>` : '')
  const begin =
    '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
    `<w:r><w:instrText xml:space="preserve">${escapeXmlText(instruction)}</w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
  const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'

  return entries.map((entry, i) => {
    const first = i === 0 ? begin : ''
    const last = i === entries.length - 1 ? end : ''
    return `<w:p>${pPr(entry.level)}${first}${entryRuns(entry.text, entry.pageNo)}${last}</w:p>`
  })
}

/**
 * Caption paragraph: `<label> <SEQ label> <text>`, e.g. "Figure 1 System architecture".
 * The SEQ field is marked dirty so Word renumbers all captions on open; the
 * static number is the visible result until then.
 */
export function generateCaptionXml(label: string, number: number, text: string): string {
  const rPr = '<w:rPr><w:color w:val="44546A"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>'
  const run = (inner: string) => `<w:r>${rPr}${inner}</w:r>`
  return (
    '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="80" w:after="200"/></w:pPr>' +
    run(`<w:t xml:space="preserve">${escapeXmlText(label)} </w:t>`) +
    run('<w:fldChar w:fldCharType="begin" w:dirty="true"/>') +
    run(
      `<w:instrText xml:space="preserve"> SEQ ${escapeXmlText(label)} \\* ARABIC </w:instrText>`,
    ) +
    run('<w:fldChar w:fldCharType="separate"/>') +
    run(`<w:t>${number}</w:t>`) +
    run('<w:fldChar w:fldCharType="end"/>') +
    (text ? run(`<w:t xml:space="preserve"> ${escapeXmlText(text)}</w:t>`) : '') +
    '</w:p>'
  )
}

/**
 * INDEX field as one w:p per cached entry line, alphabetically sorted. The
 * begin fldChar is dirty so Word rebuilds entries and page numbers on open.
 */
export function generateIndexFieldXml(terms: string[]): string[] {
  const unique = [...new Set(terms.map((t) => t.trim()).filter(Boolean))]
  if (unique.length === 0) return []
  unique.sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const begin =
    '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r>' +
    '<w:r><w:instrText xml:space="preserve"> INDEX \\c "2" </w:instrText></w:r>' +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
  const end = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  const pPr =
    '<w:pPr><w:tabs><w:tab w:val="right" w:leader="dot" w:pos="4300"/></w:tabs>' +
    '<w:rPr><w:noProof/></w:rPr></w:pPr>'
  return unique.map((term, i) => {
    const first = i === 0 ? begin : ''
    const last = i === unique.length - 1 ? end : ''
    return (
      `<w:p>${pPr}${first}` +
      `<w:r><w:rPr><w:noProof/></w:rPr><w:t xml:space="preserve">${escapeXmlText(term)}</w:t></w:r>` +
      '<w:r><w:rPr><w:noProof/></w:rPr><w:tab/></w:r>' +
      `${last}</w:p>`
    )
  })
}

function generateRunsXml(runs: Run[], ctx: GenerateContext, after?: AfterRun): string {
  return runsXml(runs, ctx.allocateHyperlinkRel, after)
}

/** markup written right after run `index` (or the link group holding it), inside its revision */
interface AfterRun {
  index: number
  xml: string
}

/** OOXML runs without relationship allocation (header/footer parts, ...) */
export function inlineRunsXml(runs: Run[]): string {
  return runsXml(runs, null)
}

/**
 * OOXML runs for a run list. `allocate` mints rIds for new external links;
 * pass null where no relationship allocation is possible (textbox patches) —
 * links without an existing rId then degrade to plain runs.
 */
// One sequence of new revision ids for every paragraph, never lowered: a sequence per paragraph
// gave two paragraphs of one save the same ids. A save raises it above its part's w:ids first.
let revisionIdSeq = 9000
export const nextRevisionId = (): string => String(++revisionIdSeq)
export function raiseRevisionIds(above: number): void {
  revisionIdSeq = Math.max(revisionIdSeq, above)
}
// a kept id is written once per save: a revision written in two parts (both sides of a
// control's edge, a paragraph split inside it) takes a new id for the second
const keptRevisionIds = new Set<string>()
export const startRevisionIds = (): void => keptRevisionIds.clear()

function runsXml(
  input: Run[],
  allocate: ((href: string) => string) | null,
  after?: AfterRun,
): string {
  // a field whose result was split (part of it formatted) is one complex field, as a citation's
  // parts, its code before the first run (parts may sit in different revisions or links)
  const sameField = (a: Run | undefined, b: Run) =>
    !!a &&
    !a.zoteroFieldPart &&
    a.fldCodeXml === b.fldCodeXml &&
    a.fldSimple === b.fldSimple &&
    a.instrField === b.instrField
  const runs = input.map((run, i): Run => {
    // the first result run of a field that runs on past its paragraph, formatted in part
    const before = input[i - 1]
    if (
      run.zoteroFieldPart === 'begin' &&
      before?.zoteroFieldPart === 'begin' &&
      before.zoteroFieldId === run.zoteroFieldId &&
      before.fldCodeXml === run.fldCodeXml &&
      before.instrField === run.instrField
    )
      return { ...run, zoteroFieldPart: 'inside' }
    if ((!run.fldCodeXml && run.fldSimple === undefined) || run.zoteroFieldPart) return run
    const prev = sameField(input[i - 1], run)
    const next = sameField(input[i + 1], run)
    if (!prev && !next) return run
    const part = !prev ? 'begin' : !next ? 'end' : 'inside'
    return { ...run, fldSimple: undefined, zoteroFieldPart: part }
  })
  // comment ranges: re-emit start/end/reference markers around the first..last
  // run each id covers, so editing a commented paragraph keeps its comments
  const firstOf = new Map<string, number>()
  const lastOf = new Map<string, number>()
  runs.forEach((run, i) => {
    for (const id of run.commentIds ?? []) {
      if (!firstOf.has(id)) firstOf.set(id, i)
      lastOf.set(id, i)
    }
  })
  const startsAt = (i: number) =>
    [...firstOf]
      .filter(([, at]) => at === i)
      .map(([id]) => `<w:commentRangeStart w:id="${escapeXmlAttr(id)}"/>`)
      .join('')
  const endsAt = (i: number) =>
    [...lastOf]
      .filter(([, at]) => at === i)
      .map(
        ([id]) =>
          `<w:commentRangeEnd w:id="${escapeXmlAttr(id)}"/>` +
          `<w:r><w:commentReference w:id="${escapeXmlAttr(id)}"/></w:r>`,
      )
      .join('')

  const parts: string[] = []

  // Move ranges surround their whole span, including later revisions that split
  // the original move into several run groups.
  const moveRanges = new Map<
    string,
    { first: number; last: number; start?: string; end?: string }
  >()
  runs.forEach((run, index) => {
    for (const revision of [run.ins, run.del]) {
      if (!revision?.move) continue
      const move = revision.move
      const key = JSON.stringify(move)
      const range = moveRanges.get(key)
      if (range) range.last = index
      else
        moveRanges.set(key, {
          first: index,
          last: index,
          start: move.rangeStart,
          end: move.rangeEnd,
        })
    }
  })

  // inline content controls: the text each holds now, and which already wrote its w:id
  const sdtChain = (run: Run) => {
    const chain: InlineSdt[] = []
    for (let sdt = run.sdt; sdt; sdt = sdt.parent) chain.unshift(sdt)
    return chain
  }
  const sdtText = new Map<number, string>()
  for (const run of runs)
    for (const sdt of sdtChain(run)) sdtText.set(sdt.key, (sdtText.get(sdt.key) ?? '') + run.text)
  const sdtWritten = new Set<number>()
  const sdtOpen = (sdt: NonNullable<Run['sdt']>) => {
    let pr = sdt.pr
    // typed text is no longer the placeholder; a control split by a tracked change
    // keeps its id on the first part
    if (sdtText.get(sdt.key) !== sdt.text) pr = pr.replace(/<w:showingPlcHdr\b[^>]*\/>/g, '')
    if (sdtWritten.has(sdt.key)) pr = pr.replace(/<w:id\b[^>]*\/>/g, '')
    sdtWritten.add(sdt.key)
    return `<w:sdt>${pr}${sdt.endPr ?? ''}<w:sdtContent>`
  }

  // serialize run indices [from, to) handling content control and hyperlink grouping
  // + comment markers
  // `depth`: how many of the run's controls, outermost first, are already open
  const emitRange = (from: number, to: number, depth = 0) => {
    let i = from
    while (i < to) {
      const run = runs[i]
      const sdt = sdtChain(run)[depth]
      if (sdt) {
        const start = i
        while (i < to && sdtChain(runs[i])[depth]?.key === sdt.key) i++
        parts.push(sdtOpen(sdt))
        emitRange(start, i, depth + 1)
        parts.push('</w:sdtContent></w:sdt>')
      } else if (run.link) {
        // group consecutive runs sharing the same link target; runs parsed from
        // distinct w:hyperlink elements (own rId) stay separate so no relationship is orphaned
        const group: Run[] = []
        const groupStart = i
        const href = run.link.href
        let rId = run.link.rId
        while (i < to && runs[i].link && runs[i].link!.href === href) {
          const next = runs[i].link!.rId
          if (group.length > 0 && next !== undefined && rId !== undefined && next !== rId) break
          if (!runs[i].link!.field !== !run.link.field) break
          rId = rId ?? next
          group.push(runs[i])
          i++
        }
        // a comment boundary inside the link group widens to the whole hyperlink
        for (let j = groupStart; j < i; j++) parts.push(startsAt(j))
        const tooltip = group[0]?.link?.tooltip
        const tipAttr = tooltip ? ` w:tooltip="${escapeXmlAttr(tooltip)}"` : ''
        // a quote (from an edited target or tooltip) cannot stand in the field's code
        if (run.link.field && !`${href}${tooltip ?? ''}`.includes('"')) {
          const instr = ` HYPERLINK "${href}"${tooltip ? ` \\o "${tooltip}"` : ''} `
          const fld = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`
          parts.push(
            fld('begin') +
              `<w:r><w:instrText xml:space="preserve">${escapeXmlText(instr)}</w:instrText></w:r>` +
              fld('separate') +
              group.map((r) => runFragmentXml(r, false)).join('') +
              fld('end'),
          )
        } else if (href.startsWith('#')) {
          const inner = group.map((r) => runFragmentXml(r, true)).join('')
          parts.push(
            `<w:hyperlink w:anchor="${escapeXmlAttr(href.slice(1))}"${tipAttr}>${inner}</w:hyperlink>`,
          )
        } else {
          const finalRId = rId ?? allocate?.(href)
          if (finalRId) {
            const inner = group.map((r) => runFragmentXml(r, true)).join('')
            parts.push(
              `<w:hyperlink r:id="${escapeXmlAttr(finalRId)}"${tipAttr}>${inner}</w:hyperlink>`,
            )
          } else {
            parts.push(group.map((r) => runFragmentXml(r, false)).join(''))
          }
        }
        for (let j = groupStart; j < i; j++) parts.push(endsAt(j))
        if (after && after.index >= groupStart && after.index < i) parts.push(after.xml)
      } else {
        parts.push(startsAt(i))
        parts.push(runFragmentXml(run, false))
        parts.push(endsAt(i))
        if (after?.index === i) parts.push(after.xml)
        i++
      }
    }
  }

  // tracked changes: wrap consecutive runs of the same revision in w:ins / w:del.
  // An insertion later deleted (both set) nests w:del inside w:ins, as Word does.
  const revKey = (r: Run) =>
    r.ins || r.del
      ? JSON.stringify([
          r.ins?.author ?? null,
          r.ins?.date ?? null,
          r.ins?.id ?? null,
          r.del?.author ?? null,
          r.del?.date ?? null,
          r.del?.id ?? null,
          r.ins?.move ?? null,
          r.del?.move ?? null,
        ])
      : ''
  const revAttrs = (info: { author: string; date?: string; id?: string }) =>
    ` w:id="${escapeXmlAttr(info.id ?? nextRevisionId())}"` +
    ` w:author="${escapeXmlAttr(info.author)}"` +
    (info.date ? ` w:date="${escapeXmlAttr(info.date)}"` : '')

  const revOpen = (tag: string, info: { author: string; date?: string; id?: string }) => {
    const id = info.id !== undefined && keptRevisionIds.has(info.id) ? undefined : info.id
    if (id !== undefined) keptRevisionIds.add(id)
    return `<${tag}${revAttrs({ ...info, id })}>`
  }
  // `depth` controls of the runs are open around [from, to)
  const emitRevisions = (from: number, to: number, depth: number) => {
    let g = from
    while (g < to) {
      const key = revKey(runs[g])
      let end = g
      while (end < to && revKey(runs[end]) === key) end++
      for (const range of moveRanges.values()) {
        if (range.first === g && range.start) parts.push(range.start)
      }
      if (key === '') {
        emitRange(g, end, depth)
      } else {
        // a tracked move saves as w:moveTo / w:moveFrom inside its range markers
        const { ins, del } = runs[g]
        const insTag = ins?.move ? 'w:moveTo' : 'w:ins'
        const delTag = del?.move ? 'w:moveFrom' : 'w:del'
        if (ins) parts.push(revOpen(insTag, ins))
        if (del) parts.push(revOpen(delTag, del))
        emitRange(g, end, depth)
        if (del) parts.push(`</${delTag}>`)
        if (ins) parts.push(`</${insTag}>`)
      }
      for (const range of [...moveRanges.values()].reverse()) {
        if (range.last === end - 1 && range.end) parts.push(range.end)
      }
      g = end
    }
  }
  // a control only part of whose text is a tracked change goes around the change, as Word
  // writes it; one wholly inside a change stays inside it
  const emitControls = (from: number, to: number, depth: number) => {
    let i = from
    let rest = from
    while (i < to) {
      const start = i
      const sdt = sdtChain(runs[i])[depth]
      const same = (r: Run) => sdtChain(r)[depth]?.key === sdt?.key
      while (i < to && (sdt ? same(runs[i]) : !sdtChain(runs[i])[depth])) i++
      if (!sdt || runs.slice(start, i).every((r) => revKey(r) === revKey(runs[start]))) continue
      emitRevisions(rest, start, depth)
      parts.push(sdtOpen(sdt))
      emitControls(start, i, depth + 1)
      parts.push('</w:sdtContent></w:sdt>')
      rest = i
    }
    emitRevisions(rest, to, depth)
  }
  emitControls(0, runs.length, 0)
  return parts.join('')
}

/**
 * One run's OOXML, including atomic constructs the plain-text run cannot
 * express: footnote/endnote reference markers and trailing XE index fields.
 */
/** Runs whose text mixes box glyphs with typed characters: each glyph becomes
 *  its own field / control, the characters between them plain runs. */
function splitGlyphRuns(
  run: Run,
  isGlyph: (ch: string) => boolean,
  glyphXml: (ch: string) => string,
  plainXml: (text: string) => string,
): string {
  let out = ''
  let plain = ''
  for (const ch of run.text) {
    if (isGlyph(ch)) {
      if (plain) out += plainXml(plain)
      plain = ''
      out += glyphXml(ch)
    } else plain += ch
  }
  if (plain) out += plainXml(plain)
  return out
}

function runFragmentXml(run: Run, insideLink: boolean): string {
  // atomic inline formula: the stored <m:oMath> fragment is already valid
  // paragraph content (patch.ts adds the xmlns:m declaration when missing)
  if (run.math) return run.math.omml
  // atomic phonetic guide: the exact <w:ruby> fragment re-wrapped in a run
  if (run.ruby) return `<w:r>${run.ruby.xml}</w:r>`
  // atomic cell picture: the exact <w:drawing> fragment re-wrapped in a run
  if (run.image) {
    const text = run.text === '' ? '' : generateRunXml({ ...run, image: undefined }, insideLink)
    return `${text}<w:r>${run.rawRPr ?? ''}${run.image.xml}</w:r>`
  }
  if (run.ptab && run.text === '\t') return `<w:r>${runRPrXml(run, insideLink)}${run.ptab}</w:r>`
  if (run.sym) {
    return (
      `<w:r>${runRPrXml(run, insideLink)}<w:sym w:font="${escapeXmlAttr(run.sym.font)}"` +
      ` w:char="${escapeXmlAttr(run.sym.char)}"/></w:r>`
    )
  }
  if (run.noteRef) {
    const tag = run.noteRef.kind === 'footnote' ? 'w:footnoteReference' : 'w:endnoteReference'
    let mark = run.noteRef.mark
    if (run.del && !run.del.move) mark = mark?.replace(/(<\/?w:)t(?=[\s/>])/g, '$1delText')
    return (
      `<w:r><w:rPr>${run.noteRef.hidden ? '<w:vanish/>' : ''}<w:vertAlign w:val="superscript"/></w:rPr>` +
      `<${tag}${mark === undefined ? '' : ' w:customMarkFollows="1"'}` +
      ` w:id="${escapeXmlAttr(run.noteRef.id)}"/>${mark ?? ''}</w:r>`
    )
  }
  if (run.refField !== undefined) {
    // cross-reference: full REF field, run text is the cached display result;
    // the original instruction (with its switches) is written back verbatim
    const name = run.refField.replace(/"/g, '')
    const instr = run.refInstr ?? ` REF ${name} \\h `
    return (
      `<w:r><w:fldChar w:fldCharType="begin"${run.fldDirty ? ' w:dirty="true"' : ''}/></w:r>` +
      `<w:r><w:instrText xml:space="preserve">${escapeXmlText(instr)}</w:instrText></w:r>` +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      generateRunXml({ ...run, refField: undefined, fldDirty: undefined }, insideLink) +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    )
  }
  if (run.sdtCheckboxXml) {
    // Each box glyph in the run is one control sharing the same w:sdtPr, with
    // w14:checked set from the glyph; other characters are plain text beside it.
    // No glyph left means the user typed over the box, and the control goes.
    const glyphs = sdtCheckboxGlyphs(run.sdtCheckboxXml)
    const inner = (text: string) =>
      generateRunXml({ ...run, text, sdtCheckboxXml: undefined }, insideLink)
    return splitGlyphRuns(
      run,
      (ch) => ch === glyphs.checked || ch === glyphs.unchecked,
      (ch) =>
        `<w:sdt>${syncSdtCheckbox(run.sdtCheckboxXml!, sdtCheckboxIsChecked(run.sdtCheckboxXml!, ch))}` +
        `<w:sdtContent>${inner(ch)}</w:sdtContent></w:sdt>`,
      inner,
    )
  }
  if (run.instrField !== undefined) {
    // Generic inline field: run text is the cached result; the instruction is written back verbatim.
    // A preserved begin run (form fields: w:ffData) replaces the bare begin, and the run text is a
    // synthesized glyph Word must not see as a cached result — Word draws the box from ffData.
    const instrXml =
      `<w:r><w:instrText xml:space="preserve"> ${escapeXmlText(run.instrField)} </w:instrText></w:r>` +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>'
    const endXml = '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
    if (run.fldSimple !== undefined) {
      return (
        `<w:fldSimple w:instr=" ${escapeXmlAttr(run.instrField)} "${run.fldDirty ? ' w:dirty="true"' : ''}${run.fldSimple}>` +
        generateRunXml(
          { ...run, instrField: undefined, fldDirty: undefined, fldSimple: undefined },
          insideLink,
        ) +
        '</w:fldSimple>'
      )
    }
    // a citation's code goes back as it was read (citation-fields.ts)
    const codeXml = run.fldCodeXml ?? '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' + instrXml
    if (run.zoteroFieldPart && run.zoteroFieldPart !== 'single') {
      const cachedXml = generateRunXml(
        {
          ...run,
          instrField: undefined,
          zoteroFieldId: undefined,
          zoteroFieldPart: undefined,
          fldCodeXml: undefined,
        },
        insideLink,
      )
      if (run.zoteroFieldPart === 'begin') return codeXml + cachedXml
      if (run.zoteroFieldPart === 'end') return cachedXml + endXml
      return cachedXml
    }
    if (run.fldBeginXml) {
      // Adjacent identical checkboxes merge into one text node in the editor
      // (equal marks), so each ☐/☒ glyph in the run is one field sharing the
      // same ffData; characters typed beside them survive as plain text runs.
      // The glyph is the source of truth for the checked state: an in-editor
      // ☐↔☒ edit must land in w:checked or Word keeps the old state.
      const syncedField = (checked: boolean): string => {
        const val = `<w:checked w:val="${checked ? '1' : '0'}"/>`
        let begin = run.fldBeginXml!.replace(/<w:checked(?:\s[^>]*)?\/>/g, '')
        if (begin.includes('</w:checkBox>'))
          begin = begin.replace('</w:checkBox>', `${val}</w:checkBox>`)
        else
          begin = begin.replace(/<w:checkBox((?:\s[^>]*)?)\/>/, `<w:checkBox$1>${val}</w:checkBox>`)
        return begin + instrXml + endXml
      }
      // no glyph left = the user typed over / deleted the checkbox; Word also
      // removes the form field then, so only the replacement text survives
      return splitGlyphRuns(
        run,
        (ch) => ch === '☐' || ch === '☒',
        (ch) => syncedField(ch === '☒'),
        (plain) =>
          generateRunXml(
            { ...run, text: plain, instrField: undefined, fldBeginXml: undefined },
            insideLink,
          ),
      )
    }
    if (run.fldCodeXml) {
      return (
        run.fldCodeXml +
        generateRunXml(
          { ...run, instrField: undefined, fldDirty: undefined, fldCodeXml: undefined },
          insideLink,
        ) +
        endXml
      )
    }
    return (
      `<w:r><w:fldChar w:fldCharType="begin"${run.fldDirty ? ' w:dirty="true"' : ''}/></w:r>` +
      instrXml +
      generateRunXml({ ...run, instrField: undefined, fldDirty: undefined }, insideLink) +
      endXml
    )
  }
  let xml = run.text === '' ? '' : generateRunXml(run, insideLink)
  if (run.xeTerm !== undefined) {
    // embedded quotes would break the field instruction syntax; drop them
    const term = run.xeTerm.replace(/"/g, '')
    const switches = run.xeSwitches ? `${run.xeSwitches} ` : ''
    xml +=
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      `<w:r><w:instrText xml:space="preserve"> XE "${escapeXmlText(term)}" ${escapeXmlText(switches)}</w:instrText></w:r>` +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
  }
  return xml
}

/** CT_RPr child sequence (subset), for schema-ordered assembly and merging */
export const RPR_CHILD_ORDER = [
  'w:rStyle',
  'w:rFonts',
  'w:b',
  'w:bCs',
  'w:i',
  'w:iCs',
  'w:caps',
  'w:smallCaps',
  'w:strike',
  'w:dstrike',
  'w:outline',
  'w:shadow',
  'w:emboss',
  'w:imprint',
  'w:noProof',
  'w:snapToGrid',
  'w:vanish',
  'w:webHidden',
  'w:color',
  'w:spacing',
  'w:w',
  'w:kern',
  'w:position',
  'w:sz',
  'w:szCs',
  'w:highlight',
  'w:u',
  'w:effect',
  'w:bdr',
  'w:shd',
  'w:fitText',
  'w:vertAlign',
  'w:rtl',
  'w:cs',
  'w:em',
  'w:lang',
  'w:eastAsianLayout',
  'w:specVanish',
  'w:oMath',
  'w:rPrChange',
]

/** rPr children modeled by the run model, grouped by modeled field (tags within a group are kept or rebuilt together) */
const RUN_MANAGED_GROUPS: Array<{ key: string; tags: string[] }> = [
  { key: 'rStyle', tags: ['w:rStyle'] },
  { key: 'rFonts', tags: ['w:rFonts'] },
  { key: 'bold', tags: ['w:b', 'w:bCs'] },
  { key: 'italic', tags: ['w:i', 'w:iCs'] },
  { key: 'strike', tags: ['w:strike'] },
  { key: 'caps', tags: ['w:caps', 'w:smallCaps'] },
  { key: 'dstrike', tags: ['w:dstrike'] },
  { key: 'vanish', tags: ['w:vanish'] },
  { key: 'color', tags: ['w:color'] },
  { key: 'spacing', tags: ['w:spacing'] },
  { key: 'scale', tags: ['w:w'] },
  { key: 'kern', tags: ['w:kern'] },
  { key: 'position', tags: ['w:position'] },
  { key: 'size', tags: ['w:sz', 'w:szCs'] },
  { key: 'highlight', tags: ['w:highlight'] },
  { key: 'underline', tags: ['w:u'] },
  { key: 'shading', tags: ['w:shd'] },
  { key: 'vertAlign', tags: ['w:vertAlign'] },
  { key: 'rtl', tags: ['w:rtl'] },
  { key: 'rPrChange', tags: ['w:rPrChange'] },
]

const rawAttr = (xml: string | undefined, attr: string): string | undefined =>
  xml ? new RegExp(` ${attr}="([^"]*)"`).exec(xml)?.[1] : undefined

/** String version of boolProp: element present means true unless w:val negates it */
function rawBool(xml: string | undefined): boolean {
  return rawOnOff(xml) === true
}

/** Tri-state read of a toggle element: undefined when absent */
function rawOnOff(xml: string | undefined): boolean | undefined {
  if (!xml) return undefined
  const val = rawAttr(xml, 'w:val')
  if (val === undefined) return true
  return !['0', 'false', 'none', 'off'].includes(val.toLowerCase())
}

const rawInt = (xml: string | undefined): number | undefined => {
  const v = rawAttr(xml, 'w:val')
  if (v === undefined) return undefined
  const n = parseInt(v, 10)
  return Number.isNaN(n) ? undefined : n
}

/** Mirrors the parse side: w:caps wins over w:smallCaps; either explicitly off reads as 'none' */
function rawCaps(caps: string | undefined, smallCaps: string | undefined): Run['caps'] {
  const c = rawOnOff(caps)
  const sc = rawOnOff(smallCaps)
  if (c) return 'all'
  if (sc) return 'small'
  if (c === false || sc === false) return 'none'
  return undefined
}

const onOffXml = (tag: string, on: boolean): string => (on ? `<${tag}/>` : `<${tag} w:val="0"/>`)

/** rFonts built from the model alone (no original element to preserve).
 * Latin-only keeps eastAsia empty; a lone primary font fills every slot (legacy behavior);
 * a complex-script font fills the cs slot instead of mirroring the ascii font. */
function freshRFontsXml(
  font: string | undefined,
  fontAscii: string | undefined,
  fontCs?: string,
  eastAsiaFont?: string,
): string {
  // Older callers use a lone primary font for every slot. Explicit slot edits
  // must leave the other slots absent so their style/theme inheritance survives.
  const legacy = font && fontAscii === undefined && eastAsiaFont === undefined ? font : undefined
  const ascii = fontAscii ?? legacy
  // a Latin-only run carries the same face in both slots; writing it as eastAsia
  // would pin CJK to the Latin font (see mergeRFontsXml)
  const ea = eastAsiaFont ?? (fontAscii !== undefined && font === fontAscii ? undefined : font)
  const cs = fontCs ?? legacy
  return `<w:rFonts${ascii ? ` w:ascii="${escapeXmlAttr(ascii)}"` : ''}${ea ? ` w:eastAsia="${escapeXmlAttr(ea)}"` : ''}${ascii ? ` w:hAnsi="${escapeXmlAttr(ascii)}"` : ''}${cs ? ` w:cs="${escapeXmlAttr(cs)}"` : ''}/>`
}

/**
 * Rebuild rFonts merging the model into the original attributes: only the slots the
 * model holds are overwritten (their theme attrs dropped so the explicit value wins);
 * cs/hint and any untouched slot keep their original values.
 */
function mergeRFontsXml(rawXml: string, run: Run): string {
  const attrs = new Map<string, string>()
  for (const m of rawXml.matchAll(/ ([\w:]+)="([^"]*)"/g)) attrs.set(m[1], m[2])
  // run.font may just be the parse-side derivation of an ascii-only element; writing
  // it back would invent an eastAsia slot that pins CJK to the old Latin font. Only
  // write eastAsia when the slot already existed or the user actually changed it.
  const rawPrimary = attrs.get('w:eastAsia') ?? attrs.get('w:ascii') ?? attrs.get('w:hAnsi')
  const hadEastAsia = attrs.has('w:eastAsia') || attrs.has('w:eastAsiaTheme')
  const set = (slot: string, theme: string, value: string) => {
    attrs.set(slot, escapeXmlAttr(value))
    attrs.delete(theme)
  }
  // slots still equal to their theme-resolved value are untouched: keep the theme attrs
  if (run.fontAscii && run.fontAscii !== run.themeRFonts?.fontAscii) {
    set('w:ascii', 'w:asciiTheme', run.fontAscii)
    set('w:hAnsi', 'w:hAnsiTheme', run.fontAscii)
  }
  if (
    run.font &&
    run.font !== run.themeRFonts?.font &&
    (hadEastAsia || run.font !== rawPrimary || run.eastAsiaFont !== undefined)
  ) {
    set('w:eastAsia', 'w:eastAsiaTheme', run.font)
  }
  if (run.fontCs) set('w:cs', 'w:cstheme', run.fontCs)
  return `<w:rFonts${[...attrs].map(([k, v]) => ` ${k}="${v}"`).join('')}/>`
}

function revisionRPrChangeXml(run: Run): string | null {
  const change = run.rPrChange
  if (!change) return null
  const old = change.old ?? {}
  const props: string[] = []
  if (old.styleId) props.push(`<w:rStyle w:val="${escapeXmlAttr(old.styleId)}"/>`)
  if (old.font || old.fontAscii) props.push(freshRFontsXml(old.font, old.fontAscii))
  // no Cs twins here: this nested w:rPr records what the run looked like before the tracked
  // revision, and old.bold cannot tell w:b from w:b plus w:bCs. Adding them would invent a
  // complex-script flag the document never had, so rejecting the revision would bold Arabic
  // that was never bold.
  if (old.bold) props.push('<w:b/>')
  if (old.italic) props.push('<w:i/>')
  if (old.strike) props.push('<w:strike/>')
  if (old.color) props.push(`<w:color w:val="${escapeXmlAttr(old.color)}"/>`)
  if (old.charSpacingTwips) props.push(`<w:spacing w:val="${old.charSpacingTwips}"/>`)
  if (old.charScalePct) props.push(`<w:w w:val="${old.charScalePct}"/>`)
  if (old.sizeHalfPoints) {
    props.push(`<w:sz w:val="${old.sizeHalfPoints}"/>`)
    props.push(`<w:szCs w:val="${old.sizeHalfPoints}"/>`)
  }
  if (old.highlight) props.push(`<w:highlight w:val="${escapeXmlAttr(old.highlight)}"/>`)
  if (old.underline) props.push('<w:u w:val="single"/>')
  if (old.vertAlign) props.push(`<w:vertAlign w:val="${old.vertAlign}"/>`)
  const attrs =
    ` w:id="${escapeXmlAttr(change.id ?? nextRevisionId())}"` +
    ` w:author="${escapeXmlAttr(change.author)}"` +
    (change.date ? ` w:date="${escapeXmlAttr(change.date)}"` : '')
  return `<w:rPrChange${attrs}><w:rPr>${props.join('')}</w:rPr></w:rPrChange>`
}

/** Fresh rPr children for the modeled fields (one-to-one with what buildRun reads on the parse side) */
function modelRPrChildren(run: Run, insideLink: boolean): PPrChild[] {
  const out: PPrChild[] = []
  // a link run keeps the document's own character style (localized ids like "ae")
  const styleId = run.styleId ?? (insideLink && !run.link?.plain ? 'Hyperlink' : undefined)
  if (styleId) out.push({ name: 'w:rStyle', xml: `<w:rStyle w:val="${escapeXmlAttr(styleId)}"/>` })
  if (run.font || run.fontAscii || run.fontCs) {
    out.push({
      name: 'w:rFonts',
      xml: freshRFontsXml(run.font, run.fontAscii, run.fontCs, run.eastAsiaFont),
    })
  }
  // the Cs twins carry the same flag for complex-script text; without them clicking Bold
  // on Arabic or Hebrew changes nothing on screen, which is what Word writes too
  if (run.bold) {
    out.push({ name: 'w:b', xml: '<w:b/>' }, { name: 'w:bCs', xml: '<w:bCs/>' })
  }
  if (run.italic) {
    out.push({ name: 'w:i', xml: '<w:i/>' }, { name: 'w:iCs', xml: '<w:iCs/>' })
  }
  if (run.strike) out.push({ name: 'w:strike', xml: '<w:strike/>' })
  if (run.caps === 'all') out.push({ name: 'w:caps', xml: '<w:caps/>' })
  else if (run.caps === 'small') out.push({ name: 'w:smallCaps', xml: '<w:smallCaps/>' })
  else if (run.caps === 'none') {
    out.push(
      { name: 'w:caps', xml: onOffXml('w:caps', false) },
      { name: 'w:smallCaps', xml: onOffXml('w:smallCaps', false) },
    )
  }
  if (run.dstrike !== undefined)
    out.push({ name: 'w:dstrike', xml: onOffXml('w:dstrike', run.dstrike) })
  if (run.vanishOwn !== undefined)
    out.push({ name: 'w:vanish', xml: onOffXml('w:vanish', run.vanishOwn) })
  if (run.color)
    out.push({ name: 'w:color', xml: `<w:color w:val="${escapeXmlAttr(run.color)}"/>` })
  if (run.charSpacingTwips !== undefined)
    out.push({ name: 'w:spacing', xml: `<w:spacing w:val="${run.charSpacingTwips}"/>` })
  if (run.charScalePct) out.push({ name: 'w:w', xml: `<w:w w:val="${run.charScalePct}"/>` })
  if (run.kernHalfPoints !== undefined)
    out.push({ name: 'w:kern', xml: `<w:kern w:val="${run.kernHalfPoints}"/>` })
  if (run.positionHalfPoints)
    out.push({ name: 'w:position', xml: `<w:position w:val="${run.positionHalfPoints}"/>` })
  if (run.sizeHalfPoints) {
    out.push({ name: 'w:sz', xml: `<w:sz w:val="${run.sizeHalfPoints}"/>` })
    out.push({ name: 'w:szCs', xml: `<w:szCs w:val="${run.sizeHalfPoints}"/>` })
  }
  if (run.highlight)
    out.push({ name: 'w:highlight', xml: `<w:highlight w:val="${escapeXmlAttr(run.highlight)}"/>` })
  if (run.underline) out.push({ name: 'w:u', xml: '<w:u w:val="single"/>' })
  if (run.shading) {
    out.push({
      name: 'w:shd',
      xml: `<w:shd w:val="clear" w:color="auto" w:fill="${escapeXmlAttr(run.shading)}"/>`,
    })
  }
  if (run.vertAlign)
    out.push({ name: 'w:vertAlign', xml: `<w:vertAlign w:val="${run.vertAlign}"/>` })
  if (run.rtl) out.push({ name: 'w:rtl', xml: '<w:rtl/>' })
  const rPrChange = revisionRPrChangeXml(run)
  if (rPrChange) out.push({ name: 'w:rPrChange', xml: rPrChange })
  return out
}

/**
 * Merge the raw rPr slice with the run model: groups whose model value matches the raw
 * encoding keep their original bytes (double underline/themeColor/all four rFonts slots
 * do not degrade); mismatched (edited) groups are rebuilt from the model; children the
 * model does not cover (bdr/em/lang/effects…) are always kept.
 */
export function mergeRPrModel(rawRPr: string, run: Run, insideLink: boolean): string {
  const open = /^<w:rPr(?: [^>]*)?>/.exec(rawRPr)?.[0]
  const fresh = modelRPrChildren(run, insideLink)
  if (!open) {
    // '<w:rPr/>' or unrecognizable: rebuild from the model
    return fresh.length > 0 ? `<w:rPr>${fresh.map((c) => c.xml).join('')}</w:rPr>` : ''
  }
  const inner = rawRPr.slice(open.length, rawRPr.length - '</w:rPr>'.length)
  const rawChildren = splitXmlChildren(inner)
  const rawOf = (tag: string) => rawChildren.find((c) => c.name === tag)?.xml
  // rtl runs decode bold/italic/size from the Cs twins on the parse side;
  // compare against the same elements or every untouched rtl run would get "rebuilt".
  // run.cs can be dropped by round-trips that rebuild the Run (editor marks), so an
  // explicit raw w:rtl re-selects the Cs set on its own.
  const cs = !!run.cs || rawBool(rawOf('w:rtl'))

  // Compare model vs raw-encoded values group by group; equal → keep the original bytes
  // (drop the group from fresh)
  const rebuiltTags = new Set<string>()
  const freshByGroup = new Map<string, PPrChild[]>()
  for (const g of RUN_MANAGED_GROUPS) freshByGroup.set(g.key, [])
  for (const f of fresh) {
    const g = RUN_MANAGED_GROUPS.find((grp) => grp.tags.includes(f.name))!
    freshByGroup.get(g.key)!.push(f)
  }
  const groupEqual = (key: string): boolean => {
    switch (key) {
      case 'rStyle': {
        const raw = rawAttr(rawOf('w:rStyle'), 'w:val')
        if (run.styleId) return raw === run.styleId
        // a run that already sat in the document's hyperlink (rId) stays unstyled if it was unstyled
        return raw === undefined
          ? !insideLink || !!run.link?.rId || !!run.link?.plain
          : raw === 'Hyperlink'
      }
      case 'rFonts': {
        // mirrors the parse side: primary = eastAsia ?? ascii ?? hAnsi, latin = ascii ?? hAnsi,
        // complex-script = literal w:cs
        const attrs = rawOf('w:rFonts')
        const ascii = rawAttr(attrs, 'w:ascii') ?? rawAttr(attrs, 'w:hAnsi')
        // an absent model fontCs is "untouched", not a removal: editor-rebuilt
        // Runs drop unmodeled fields, and losing w:cs on an unrelated edit
        // would corrupt complex-script runs (mergeRFontsXml likewise only
        // writes w:cs when the model carries one)
        // a model value resolved from a theme ref counts as untouched: the literal
        // attrs can never equal it, and rebuilding would materialize the theme link
        return (
          ((rawAttr(attrs, 'w:eastAsia') ?? ascii) === run.font ||
            (run.font !== undefined && run.font === run.themeRFonts?.font)) &&
          (ascii === run.fontAscii ||
            (run.fontAscii !== undefined && run.fontAscii === run.themeRFonts?.fontAscii)) &&
          (run.eastAsiaFont === undefined ||
            rawAttr(attrs, 'w:eastAsia') === run.eastAsiaFont ||
            run.eastAsiaFont === run.themeRFonts?.font) &&
          (run.fontCs === undefined || rawAttr(attrs, 'w:cs') === run.fontCs)
        )
      }
      case 'bold':
        return rawBool(rawOf(cs ? 'w:bCs' : 'w:b')) === !!run.bold
      case 'italic':
        return rawBool(rawOf(cs ? 'w:iCs' : 'w:i')) === !!run.italic
      case 'strike':
        return rawBool(rawOf('w:strike')) === !!run.strike
      case 'caps':
        return rawCaps(rawOf('w:caps'), rawOf('w:smallCaps')) === run.caps
      case 'dstrike':
        return rawBool(rawOf('w:dstrike')) === !!run.dstrike
      // `vanish` may be style-inherited; only the run's own value is compared
      case 'vanish':
        return run.vanishOwn === undefined || rawOnOff(rawOf('w:vanish')) === run.vanishOwn
      case 'spacing':
        return rawInt(rawOf('w:spacing')) === run.charSpacingTwips
      case 'scale': {
        const raw = rawInt(rawOf('w:w'))
        return (raw && raw !== 100 ? raw : undefined) === run.charScalePct
      }
      case 'kern': {
        const raw = rawAttr(rawOf('w:kern'), 'w:val')
        return (raw === undefined ? undefined : parseInt(raw, 10) || 0) === run.kernHalfPoints
      }
      case 'position':
        return (rawInt(rawOf('w:position')) || undefined) === run.positionHalfPoints
      case 'color': {
        const raw = rawAttr(rawOf('w:color'), 'w:val')
        // a theme-resolved model value never equals the cached literal; rebuilding
        // would materialize the theme link (same rule as rFonts above)
        return raw === run.color || (run.themeColor !== undefined && run.color === run.themeColor)
      }
      case 'size': {
        const raw = rawAttr(rawOf(cs ? 'w:szCs' : 'w:sz'), 'w:val')
        return (raw ? parseInt(raw, 10) || undefined : undefined) === run.sizeHalfPoints
      }
      case 'highlight': {
        const raw = rawAttr(rawOf('w:highlight'), 'w:val')
        return (raw === 'none' ? undefined : raw) === run.highlight
      }
      case 'shading': {
        const raw = rawAttr(rawOf('w:shd'), 'w:fill')
        return (raw && raw !== 'auto' ? raw : undefined) === run.shading
      }
      case 'underline': {
        // w:u is not a boolean prop: no w:val (or val="none") means no
        // underline, regardless of other attributes like w:color. Must match
        // underlineProp() used at parse time.
        const val = rawAttr(rawOf('w:u'), 'w:val')
        return (val !== undefined && val !== 'none') === !!run.underline
      }
      case 'vertAlign': {
        const raw = rawAttr(rawOf('w:vertAlign'), 'w:val')
        const modeled = raw === 'superscript' || raw === 'subscript' ? raw : undefined
        return modeled === run.vertAlign
      }
      case 'rtl':
        return rawBool(rawOf('w:rtl')) === !!run.rtl
      case 'rPrChange':
        return !!rawOf('w:rPrChange') === !!run.rPrChange
      default:
        return true
    }
  }
  const freshOut: PPrChild[] = []
  for (const g of RUN_MANAGED_GROUPS) {
    if (groupEqual(g.key)) continue
    for (const t of g.tags) rebuiltTags.add(t)
    const rawRFonts = g.key === 'rFonts' ? rawOf('w:rFonts') : undefined
    if (rawRFonts && (run.font || run.fontAscii)) {
      // edited font slots merge into the original element instead of replacing it
      freshOut.push({ name: 'w:rFonts', xml: mergeRFontsXml(rawRFonts, run) })
    } else {
      freshOut.push(...freshByGroup.get(g.key)!)
    }
  }

  const kept = rawChildren.filter((c) => !rebuiltTags.has(c.name))
  const rank = (n: string) => RPR_CHILD_ORDER.indexOf(n)
  const parts: string[] = []
  let fi = 0
  let prevRank = -1
  for (const child of kept) {
    const own = rank(child.name)
    const effective = own === -1 ? prevRank : Math.max(own, prevRank)
    while (fi < freshOut.length && rank(freshOut[fi].name) < effective)
      parts.push(freshOut[fi++].xml)
    parts.push(child.xml)
    prevRank = effective
  }
  while (fi < freshOut.length) parts.push(freshOut[fi++].xml)
  if (parts.length === 0) return ''
  return `${open}${parts.join('')}</w:rPr>`
}

// ---- new drawing paragraph generators ----

/**
 * Build a minimal <w:p> fragment that contains a floating WPS text-box anchored
 * at the cursor position with the given dimensions.
 *
 * @param widthEmu  horizontal size in EMU  (default ~5 cm = 1800000)
 * @param heightEmu vertical size in EMU    (default ~3 cm = 1080000)
 * @param id        wp:docPr id / name suffix (caller must keep unique)
 * @param fillHex   6-char solid fill hex colour (default "FFFFFF" = white)
 * @param borderHex 6-char border hex colour     (default "000000" = black)
 */
export function buildTextboxParagraphXml(opts?: {
  widthEmu?: number
  heightEmu?: number
  id?: number
  fillHex?: string
  borderHex?: string
}): string {
  const widthEmu = opts?.widthEmu ?? 1800000
  const heightEmu = opts?.heightEmu ?? 1080000
  const id = opts?.id ?? 1
  const fillHex = opts?.fillHex ?? 'FFFFFF'
  const borderHex = opts?.borderHex ?? '000000'

  const spPr =
    `<wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>` +
    `<a:ln><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln>` +
    `</wps:spPr>`

  const wsp =
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr txBox="1"/>` +
    spPr +
    `<wps:txbx><w:txbxContent><w:p><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p></w:txbxContent></wps:txbx>` +
    `<wps:bodyPr/>` +
    `</wps:wsp>`

  const graphicData =
    `<a:graphicData xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData>`

  const graphic = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${graphicData}</a:graphic>`

  const anchor =
    `<wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ` +
    `relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/>` +
    `<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${widthEmu}" cy="${heightEmu}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:wrapSquare wrapText="bothSides"/>` +
    `<wp:docPr id="${id}" name="TextBox ${id}"/>` +
    graphic +
    `</wp:anchor>`

  // Requires="wps" must resolve at the AlternateContent scope, or Word
  // reports the whole file as unreadable content
  const mcNs =
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const mcChoice =
    `<mc:Choice Requires="wps">` + `<w:drawing>${anchor}</w:drawing>` + `</mc:Choice>`

  const vmlRect =
    `<v:rect xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:${widthEmu / EMU_PER_PT}pt;height:${heightEmu / EMU_PER_PT}pt" filled="t" stroked="t">` +
    `<v:textbox><w:txbxContent><w:p><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p></w:txbxContent></v:textbox>` +
    `</v:rect>`

  const mcFallback = `<mc:Fallback>` + `<w:pict>${vmlRect}</w:pict>` + `</mc:Fallback>`

  const alternateContent =
    `<mc:AlternateContent ${mcNs}>` + mcChoice + mcFallback + `</mc:AlternateContent>`

  return `<w:p><w:r>${alternateContent}</w:r></w:p>`
}

/** one paragraph of anchored-textbox content: real runs plus ParaFormat-owned pPr */
export interface TextboxContentParagraph {
  runs: Run[]
  format?: ParaFormat
}

export interface AnchoredTextboxOptions {
  /**
   * 'paragraph': the box rides its holder paragraph through the flow (card
   * regions); 'page': absolute page coordinates (newsletter regions).
   */
  anchor: 'paragraph' | 'page'
  /**
   * EMU offsets. paragraph anchor: x from the text column, y from the holder
   * paragraph; page anchor: both from the page edges.
   */
  xEmu: number
  yEmu: number
  widthEmu: number
  heightEmu: number
  paragraphs: TextboxContentParagraph[]
  /** wp:docPr id / name suffix (caller must keep unique) */
  id?: number
  /** solid interior fill (RRGGBB); omitted = transparent */
  fillHex?: string
  /** border color (RRGGBB); omitted = no outline */
  borderHex?: string
  /** text insets in EMU; omitted = Word defaults (91440 horizontal / 45720 vertical) */
  insetsEmu?: { l: number; t: number; r: number; b: number }
  /** corner radius in EMU; maps to a:prstGeom roundRect with the matching adj */
  cornerRadiusEmu?: number
  /** written as relativeHeight base + zOrder (P16 z discipline) */
  zOrder?: number
  behindDoc?: boolean
  /** default: paragraph anchor wraps topAndBottom, page anchor wraps none */
  wrap?: 'topAndBottom' | 'none'
  /** exact line height (twips) for the holder <w:p>, so the anchor row adds no visible height */
  holderLineTwips?: number
  /** spacing-before (twips) on the holder <w:p> — the region's slot in the caller's spacing chain */
  holderSpacingBeforeTwips?: number
  /** page-break-before on the holder <w:p> (region starts its page) */
  holderPageBreakBefore?: boolean
}

/**
 * Build a <w:p> holding a floating WPS text box whose content is real,
 * editable w:p paragraphs (P20 region container). Unlike
 * buildTextboxParagraphXml (cursor-position UI insert), this variant takes
 * explicit geometry, fill, insets and z-order — pdf2docx uses it to rebuild
 * measured card/column regions.
 */
export function buildAnchoredTextboxParagraphXml(opts: AnchoredTextboxOptions): string {
  const id = opts.id ?? 1
  const { xEmu, yEmu, widthEmu, heightEmu } = opts

  const contentParaXml = (p: TextboxContentParagraph): string => {
    const children = formatPPrChildren(p.format)
    children.sort((a, b) => PPR_CHILD_ORDER.indexOf(a.name) - PPR_CHILD_ORDER.indexOf(b.name))
    const pPr = children.length > 0 ? `<w:pPr>${children.map((c) => c.xml).join('')}</w:pPr>` : ''
    return `<w:p>${pPr}${inlineRunsXml(p.runs)}</w:p>`
  }
  const txbxContent = `<w:txbxContent>${opts.paragraphs.map(contentParaXml).join('')}</w:txbxContent>`

  // roundRect radius = adj / 100000 * min(cx, cy); clamp to the spec's half-side max
  const geom = opts.cornerRadiusEmu
    ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(
        50000,
        Math.max(
          0,
          Math.round((opts.cornerRadiusEmu / Math.max(1, Math.min(widthEmu, heightEmu))) * 100000),
        ),
      )}"/></a:avLst></a:prstGeom>`
    : `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
  const fill = opts.fillHex
    ? `<a:solidFill><a:srgbClr val="${escapeXmlAttr(opts.fillHex)}"/></a:solidFill>`
    : `<a:noFill/>`
  const line = opts.borderHex
    ? `<a:ln><a:solidFill><a:srgbClr val="${escapeXmlAttr(opts.borderHex)}"/></a:solidFill></a:ln>`
    : `<a:ln><a:noFill/></a:ln>`
  const spPr =
    `<wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>` +
    geom +
    fill +
    line +
    `</wps:spPr>`

  const ins = opts.insetsEmu ?? { l: 91440, t: 45720, r: 91440, b: 45720 }
  // fixed box: a:noAutofit keeps overflowing content from growing the region
  const bodyPr =
    `<wps:bodyPr wrap="square" lIns="${Math.round(ins.l)}" tIns="${Math.round(ins.t)}" ` +
    `rIns="${Math.round(ins.r)}" bIns="${Math.round(ins.b)}" anchor="t"><a:noAutofit/></wps:bodyPr>`

  const wsp =
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr txBox="1"/>` +
    spPr +
    `<wps:txbx>${txbxContent}</wps:txbx>` +
    bodyPr +
    `</wps:wsp>`

  const graphic =
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData>` +
    `</a:graphic>`

  const relFrom = opts.anchor === 'page' ? 'page' : undefined
  const posH =
    `<wp:positionH relativeFrom="${relFrom ?? 'column'}">` +
    `<wp:posOffset>${Math.round(xEmu)}</wp:posOffset></wp:positionH>`
  const posV =
    `<wp:positionV relativeFrom="${relFrom ?? 'paragraph'}">` +
    `<wp:posOffset>${Math.round(yEmu)}</wp:posOffset></wp:positionV>`
  const wrapMode = opts.wrap ?? (opts.anchor === 'page' ? 'none' : 'topAndBottom')
  const wrapEl = wrapMode === 'topAndBottom' ? '<wp:wrapTopAndBottom/>' : '<wp:wrapNone/>'

  const anchor =
    `<wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `distT="0" distB="0" distL="0" distR="0" simplePos="0" ` +
    `relativeHeight="${251658240 + (opts.zOrder ?? 0)}" behindDoc="${opts.behindDoc ? 1 : 0}" ` +
    `locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/>` +
    posH +
    posV +
    `<wp:extent cx="${widthEmu}" cy="${heightEmu}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    wrapEl +
    `<wp:docPr id="${id}" name="Region ${id}"/>` +
    graphic +
    `</wp:anchor>`

  // Requires="wps" must resolve at the AlternateContent scope, or Word
  // reports the whole file as unreadable content
  const mcNs =
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const vmlTag = opts.cornerRadiusEmu ? 'v:roundrect' : 'v:rect'
  const vmlFill = opts.fillHex
    ? ` fillcolor="#${escapeXmlAttr(opts.fillHex)}" filled="t"`
    : ' filled="f"'
  const vmlRect =
    `<${vmlTag} xmlns:v="urn:schemas-microsoft-com:vml" ` +
    `style="position:absolute;margin-left:${xEmu / EMU_PER_PT}pt;margin-top:${yEmu / EMU_PER_PT}pt;` +
    `width:${widthEmu / EMU_PER_PT}pt;height:${heightEmu / EMU_PER_PT}pt"${vmlFill} stroked="f">` +
    `<v:textbox>${txbxContent}</v:textbox>` +
    `</${vmlTag}>`

  const alternateContent =
    `<mc:AlternateContent ${mcNs}>` +
    `<mc:Choice Requires="wps"><w:drawing>${anchor}</w:drawing></mc:Choice>` +
    `<mc:Fallback><w:pict>${vmlRect}</w:pict></mc:Fallback>` +
    `</mc:AlternateContent>`

  const holderSpacing =
    opts.holderLineTwips !== undefined || opts.holderSpacingBeforeTwips !== undefined
      ? `<w:spacing` +
        (opts.holderSpacingBeforeTwips
          ? ` w:before="${Math.round(opts.holderSpacingBeforeTwips)}"`
          : '') +
        ` w:after="0"` +
        (opts.holderLineTwips !== undefined
          ? ` w:line="${Math.round(opts.holderLineTwips)}" w:lineRule="exact"`
          : '') +
        `/>`
      : ''
  const holderBreak = opts.holderPageBreakBefore ? '<w:pageBreakBefore/>' : ''
  const holderPPr =
    holderSpacing || holderBreak ? `<w:pPr>${holderBreak}${holderSpacing}</w:pPr>` : ''
  return `<w:p>${holderPPr}<w:r>${alternateContent}</w:r></w:p>`
}

/**
 * Build a <w:p> fragment for a floating WPS shape (prstGeom) with optional
 * text content. Same anchor structure as buildTextboxParagraphXml.
 */
export function buildShapeParagraphXml(opts: {
  prst: string
  widthEmu?: number
  heightEmu?: number
  id?: number
  fillHex?: string
  borderHex?: string
  withTextbox?: boolean
}): string {
  const widthEmu = opts.widthEmu ?? 1800000
  const heightEmu = opts.heightEmu ?? 1080000
  const id = opts.id ?? 1
  const fillHex = opts.fillHex ?? '4472C4'
  const borderHex = opts.borderHex ?? '2F5496'

  const spPr =
    `<wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>` +
    `<a:prstGeom prst="${opts.prst}"><a:avLst/></a:prstGeom>` +
    `<a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>` +
    `<a:ln><a:solidFill><a:srgbClr val="${borderHex}"/></a:solidFill></a:ln>` +
    `</wps:spPr>`

  // Word centers autoshape text both ways (a survey of 279 Word-authored documents
  // puts anchor="ctr" on 72% and w:jc="center" on 74% of them). A text box is the
  // opposite case and stays top-left, which is why buildTextboxParagraphXml differs.
  const seededPara = `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t xml:space="preserve"> </w:t></w:r></w:p>`
  const txbxPart = opts.withTextbox
    ? `<wps:txbx><w:txbxContent>${seededPara}</w:txbxContent></wps:txbx>`
    : ''

  // Gallery shapes carry a style block, and its a:fontRef is what gives them light
  // text on the accent fill — Word writes no color on the runs. The fill/line refs
  // are inert here because spPr states both explicitly, but CT_ShapeStyle requires
  // all four children in this order.
  const style =
    `<wps:style>` +
    `<a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef>` +
    `<a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>` +
    `<a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef>` +
    `<a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef>` +
    `</wps:style>`

  const wsp =
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr/>` +
    spPr +
    style +
    txbxPart +
    `<wps:bodyPr anchor="ctr"/>` +
    `</wps:wsp>`

  const graphicData =
    `<a:graphicData xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData>`

  const graphic = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${graphicData}</a:graphic>`

  const anchor =
    `<wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ` +
    `relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/>` +
    `<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${widthEmu}" cy="${heightEmu}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:wrapSquare wrapText="bothSides"/>` +
    `<wp:docPr id="${id}" name="${opts.prst} ${id}"/>` +
    graphic +
    `</wp:anchor>`

  const mcNs2 =
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const mcChoice =
    `<mc:Choice Requires="wps">` + `<w:drawing>${anchor}</w:drawing>` + `</mc:Choice>`

  const vmlRect =
    `<v:rect xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:${widthEmu / EMU_PER_PT}pt;height:${heightEmu / EMU_PER_PT}pt" filled="t" stroked="t">` +
    // The VML twin renders in place of the shape on older Word builds, so it has to
    // carry the same centering (v:textbox takes the vertical half as an attribute)
    (opts.withTextbox
      ? `<v:textbox style="v-text-anchor:middle"><w:txbxContent>${seededPara}</w:txbxContent></v:textbox>`
      : '') +
    `</v:rect>`

  const mcFallback = `<mc:Fallback>` + `<w:pict>${vmlRect}</w:pict>` + `</mc:Fallback>`

  const alternateContent =
    `<mc:AlternateContent ${mcNs2}>` + mcChoice + mcFallback + `</mc:AlternateContent>`

  return `<w:p><w:r>${alternateContent}</w:r></w:p>`
}

/**
 * Build a <w:p> fragment containing a floating WordArt WPS text box.
 * The shape has no background fill; the text runs carry large size (36pt)
 * and the specified solid color. Style is approximated (no stroke/effects in
 * the saved run — the caller picks a readable solid color) — Word can open
 * the result. Presets live in the UI layer (@gladoffice/ui wordart-presets).
 */
export function buildWordArtParagraphXml(opts: {
  text?: string
  /** 6-digit hex without '#'; defaults to the Office accent blue. */
  colorHex?: string
  italic?: boolean
  widthEmu?: number
  heightEmu?: number
  id?: number
}): string {
  const widthEmu = opts.widthEmu ?? 2700000 // ~7.5 cm
  const heightEmu = opts.heightEmu ?? 720000 // ~2 cm
  const id = opts.id ?? 1
  const colorHex = opts.colorHex ?? '4472C4'
  const text = opts.text ?? 'WordArt'

  // Build run props: large font + color (schema order: b < i < color < sz)
  const rPr =
    `<w:rPr>` +
    `<w:b/>` +
    (opts.italic ? `<w:i/>` : '') +
    `<w:color w:val="${colorHex}"/>` +
    `<w:sz w:val="72"/>` + // 36pt = 72 half-points
    `<w:szCs w:val="72"/>` +
    `</w:rPr>`

  const textRun = `<w:r>${rPr}<w:t xml:space="preserve">${escapeXmlText(text)}</w:t></w:r>`
  const txbxContent = `<w:txbxContent><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${textRun}</w:p></w:txbxContent>`

  const spPr =
    `<wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>` +
    `<a:noFill/>` +
    `<a:ln><a:noFill/></a:ln>` +
    `</wps:spPr>`

  const wsp =
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    // cNvSpPr is a required wsp child; Word treats its absence as corruption
    `<wps:cNvSpPr txBox="1"/>` +
    spPr +
    `<wps:txbx>${txbxContent}</wps:txbx>` +
    `<wps:bodyPr/>` +
    `</wps:wsp>`

  const graphicData =
    `<a:graphicData xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData>`

  const graphic = `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${graphicData}</a:graphic>`

  const anchor =
    `<wp:anchor xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `distT="0" distB="0" distL="114300" distR="114300" simplePos="0" ` +
    `relativeHeight="251658240" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/>` +
    `<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>` +
    `<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${widthEmu}" cy="${heightEmu}"/>` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>` +
    `<wp:wrapSquare wrapText="bothSides"/>` +
    `<wp:docPr id="${id}" name="WordArt ${id}"/>` +
    graphic +
    `</wp:anchor>`

  // Requires="wps" must resolve at the AlternateContent scope, or Word
  // reports the whole file as unreadable content
  const mcNs =
    'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" ' +
    'xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"'
  const mcChoice =
    `<mc:Choice Requires="wps">` + `<w:drawing>${anchor}</w:drawing>` + `</mc:Choice>`

  const vmlRect =
    `<v:rect xmlns:v="urn:schemas-microsoft-com:vml" style="position:absolute;width:${widthEmu / EMU_PER_PT}pt;height:${heightEmu / EMU_PER_PT}pt" filled="f" stroked="f">` +
    `<v:textbox><w:txbxContent><w:p><w:r>${rPr}<w:t xml:space="preserve">${escapeXmlText(text)}</w:t></w:r></w:p></w:txbxContent></v:textbox>` +
    `</v:rect>`

  const mcFallback = `<mc:Fallback><w:pict>${vmlRect}</w:pict></mc:Fallback>`

  const alternateContent =
    `<mc:AlternateContent ${mcNs}>` + mcChoice + mcFallback + `</mc:AlternateContent>`

  return `<w:p><w:r>${alternateContent}</w:r></w:p>`
}

function runRPrXml(run: Run, insideLink: boolean): string {
  // OOXML requires rPr children in schema order:
  // rStyle < rFonts < b < i < strike < color < sz < highlight < u < vertAlign
  if (run.rawRPr !== undefined) return mergeRPrModel(run.rawRPr, run, insideLink)
  const props = modelRPrChildren(run, insideLink).map((c) => c.xml)
  return props.length > 0 ? `<w:rPr>${props.join('')}</w:rPr>` : ''
}

function generateRunXml(run: Run, insideLink: boolean): string {
  const rPr = runRPrXml(run, insideLink)

  // Translate embedded control characters back to OOXML elements.
  // Deleted runs carry their text in w:delText instead of w:t; moved-away text
  // (w:moveFrom) keeps w:t, as Word writes it.
  const textTag = run.del && !run.del.move ? 'w:delText' : 'w:t'
  const segments: string[] = []
  let buffer = ''
  const flush = () => {
    if (buffer !== '') {
      segments.push(`<${textTag} xml:space="preserve">${escapeXmlText(buffer)}</${textTag}>`)
      buffer = ''
    }
  }
  for (const ch of run.text) {
    if (ch === '\t') {
      flush()
      segments.push('<w:tab/>')
    } else if (ch === '\n') {
      flush()
      segments.push('<w:br/>')
    } else if (ch === '\f') {
      flush()
      segments.push('<w:br w:type="page"/>')
    } else if (ch === '\v') {
      flush()
      segments.push('<w:br w:type="column"/>')
    } else if (ch === '\u001e') {
      flush()
      segments.push('<w:br w:type="textWrapping" w:clear="all"/>')
    } else if (ch === '\u2011') {
      flush()
      segments.push('<w:noBreakHyphen/>')
    } else if (ch === '\u00ad') {
      flush()
      segments.push('<w:softHyphen/>')
    } else {
      buffer += ch
    }
  }
  flush()
  return `<w:r>${rPr}${segments.join('')}</w:r>`
}
