// SPDX-License-Identifier: Apache-2.0
// A mind map's or flowchart's outline in a tag part of its group, and its node texts inside
// their shapes (docs/spec/diagrams.md, Files, PowerPoint).
import { isGraphLayout, normalizeDiagram, type Diagram } from '@gladoffice/diagram-core'
import {
  shapeTextBox,
  syncDiagramText,
  type CanvasElement,
  type DiagramGroup,
  type GroupElement,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import {
  addContentTypeOverride,
  appendRelationship,
  elementSpid,
  escapeXmlAttr,
  patchedElementXml,
  unescapeXml,
  type OpenedPptx,
  type Slide,
  type TextElement as SlideText,
} from '@gladoffice/pptx-engine'
import type { SlideContext } from './import-context'
import { emu } from './units'

const TAG = 'GLADOFFICE_DIAGRAM'
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const TAGS_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.tags+xml'
const TAGS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/tags'

/** `node`: a shape with its text inside */
type Kind = CanvasElement['type'] | 'node'
/** a child of the group in the file: its shape id, its kind and what it draws (`diagramParts`;
 * null: the user's own) */
type KeptChild = [spid: number, kind: Kind, part: string | null]
export interface KeptOutline {
  diagram: Diagram
  children: Map<number, { kind: Kind; part: string | null }>
}

const isGraph = (g: GroupElement): g is DiagramGroup =>
  !!g.diagram && !!g.diagramParts && isGraphLayout(g.diagram.layout)

/** whether the text looks the same inside the shape as in the box it has over it */
const holds = (shape: ShapeElement, text: TextElement): boolean =>
  !(shape.rotation || shape.flipH || shape.flipV || shape.fillSketch || shape.strokeKind) &&
  text.autoHeight === false &&
  !(text.rotation || text.insets || text.shadow || text.warp || text.vertical || text.link) &&
  !text.autofit &&
  !shape.hidden === !text.hidden

interface NodeText {
  shape: ShapeElement
  text: TextElement
}
/** The texts of the diagrams among `groups` that go into their node's shape, which is right
 * before them, by the text's id. */
export function nodeTexts(groups: readonly GroupElement[]): Map<string, NodeText> {
  const out = new Map<string, NodeText>()
  for (const g of groups.filter(isGraph))
    for (const [i, text] of g.children.entries()) {
      const shape = g.children[i - 1]
      if (shape?.type !== 'shape' || text.type !== 'text') continue
      const part = g.diagramParts![text.id]
      if (part && g.diagramParts![shape.id] === part && holds(shape, text))
        out.set(text.id, { shape, text })
    }
  return out
}

/** Moves the text of the box just written to `slide` into the shape written before it. */
export function textIntoShape(slide: Slide, { shape, text }: NodeText): void {
  const box = slide.elements.pop() as SlideText
  const own = slide.elements.at(-1) as SlideText
  const rect = shapeTextBox(shape, text)
  const insets = {
    l: text.x - rect.x,
    t: text.y - rect.y,
    r: rect.x + rect.width - text.x - text.width,
    b: rect.y + rect.height - text.y - text.height,
  }
  const body = /<p:txBody>[\s\S]*<\/p:txBody>/
    .exec(patchedElementXml(box))![0]
    .replace(
      /\b([ltrb])Ins="[^"]*"/g,
      (_, side: keyof typeof insets) => `${side}Ins="${Math.max(0, emu(insets[side]))}"`,
    )
  own.anchor.originalXml = own.anchor.originalXml.replace(
    /<p:txBody>[\s\S]*<\/p:txBody>/,
    () => body,
  )
  own.text = box.text
}

/** The outline of `g` for its tag part, while its children (`spids`, by element id) are shapes of
 * `slide`; null for a group without one, or with a child that would not come back as its kind. */
export function outlineOf(
  slide: Slide,
  g: GroupElement,
  spids: ReadonlyMap<string, number>,
): string | null {
  if (!isGraph(g)) return null
  const inside = nodeTexts([g])
  const holders = new Set([...inside.values()].map(({ shape }) => shape.id))
  const xmls = new Map(slide.elements.map((e) => [elementSpid(e), e.anchor.originalXml]))
  const children: KeptChild[] = []
  for (const c of g.children) {
    if (inside.has(c.id)) continue
    const spid = spids.get(c.id)
    // a hand-drawn shape is a group of freeforms
    if (spid === undefined || (c.type !== 'group' && xmls.get(spid)?.startsWith('<p:grpSp')))
      return null
    children.push([spid, holders.has(c.id) ? 'node' : c.type, g.diagramParts![c.id] ?? null])
  }
  const nodes = g.diagram.nodes.map(({ picture: _drawn, ...node }) => node)
  return JSON.stringify({ v: 1, diagram: { ...g.diagram, nodes }, children })
}

/** The group's XML with `outline` in a tag part of its own. */
export function withOutlineTag(
  { archive }: OpenedPptx,
  slide: Slide,
  xml: string,
  outline: string,
): string {
  let n = 1
  while (archive.entries.has(`ppt/tags/tag${n}.xml`)) n++
  const path = `ppt/tags/tag${n}.xml`
  const tags = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<p:tagLst xmlns:p="${P}"><p:tag name="${TAG}" val="${escapeXmlAttr(outline)}"/></p:tagLst>`
  archive.entries.set(path, new TextEncoder().encode(tags))
  addContentTypeOverride(archive, path, TAGS_TYPE)
  const rel = appendRelationship(archive, slide.path, TAGS_REL, `../tags/tag${n}.xml`)
  // the group's own, before its children's
  return xml.replace(
    '<p:nvPr/>',
    () => `<p:nvPr><p:custDataLst><p:tags r:id="${rel}"/></p:custDataLst></p:nvPr>`,
  )
}

/** The outline a group of the file has, from its XML; `tagPart`: the tag part of a relationship.
 * Undefined without one of ours. */
export function readOutline(
  xml: string,
  tagPart: (rel: string) => string | null | undefined,
): KeptOutline | undefined {
  const own = /^<p:grpSp\b[\s\S]*?<\/p:nvGrpSpPr>/.exec(xml)?.[0] ?? ''
  const rel = /<p:tags\b[^>]*\br:id=["']([^"']+)/.exec(own)?.[1]
  for (const [tag] of ((rel && tagPart(rel)) || '').matchAll(/<p:tag\b[^>]*>/g)) {
    if (!tag.includes(`"${TAG}"`)) continue
    try {
      const kept = JSON.parse(unescapeXml(/\bval="([^"]*)"/.exec(tag)![1]!))
      const diagram = normalizeDiagram(kept.diagram)
      if (kept.v !== 1 || !isGraphLayout(diagram.layout)) return undefined
      const children = (kept.children as KeptChild[]).map(
        ([spid, kind, part]) => [spid, { kind, part }] as const,
      )
      return { diagram, children: new Map(children) }
    } catch {
      return undefined
    }
  }
  return undefined
}

/**
 * Gives an opened `group` its outline again, each node's shape and text children of their own.
 * The group stays as it is when its shapes no longer fit the outline. `hidden`: the hidden shapes.
 */
export function restoreOutline(
  group: GroupElement,
  { diagram, children: known }: KeptOutline,
  { childSpids: spids = new Map(), bySpid }: Pick<SlideContext, 'childSpids' | 'bySpid'>,
  hidden: ReadonlySet<number>,
): void {
  if (group.children.length !== known.size) return
  const children: CanvasElement[] = []
  const parts: Record<string, string> = {}
  const pictures = new Map<string, string>()
  const shapes: { of: string; spid: number; shape: ShapeElement }[] = []
  for (const c of group.children) {
    const spid = spids.get(c.id) ?? NaN
    const { kind, part } = known.get(spid) ?? {}
    const add = (el: CanvasElement) => {
      children.push(el)
      if (part) parts[el.id] = part
    }
    if (kind === 'node') {
      const [shape, text] = c.type === 'group' ? c.children : []
      if (c.rotation || shape?.type !== 'shape' || text?.type !== 'text') return
      const { insets: { l = 0, t = 0, r = 0, b = 0 } = {}, ...own } = text
      const placed = { ...shape, x: c.x, y: c.y, ...(c.link ? { link: c.link } : {}) }
      shapes.push({ of: c.id, spid, shape: placed })
      add(placed)
      add({
        ...own,
        x: c.x + text.x + l,
        y: c.y + text.y + t,
        width: Math.max(1, text.width - l - r),
        height: Math.max(1, text.height - t - b),
        autoHeight: false,
        ...(hidden.has(spid) ? { hidden: true } : {}),
      })
    } else if (c.type === kind) {
      add(c)
      if (part && c.type === 'image') pictures.set(part, c.src)
    } else return
  }
  const nodes = diagram.nodes.map((n) => {
    const picture = pictures.get(n.id)
    return picture ? { ...n, picture } : n
  })
  Object.assign(group, { children, diagram: { ...diagram, nodes }, diagramParts: parts })
  group.diagram = syncDiagramText(group as DiagramGroup)
  // a text has no shape id, so a save writes the group again when one changed
  for (const { of, spid, shape } of shapes) {
    spids.delete(of)
    spids.set(shape.id, spid)
    bySpid.set(spid, shape)
  }
}
