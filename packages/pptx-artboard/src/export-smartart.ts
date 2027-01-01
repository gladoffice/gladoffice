// SPDX-License-Identifier: Apache-2.0
// A diagram group as a real SmartArt graphic frame (docs/spec/smartart.md, PowerPoint
// files): the shared parts (diagram-core `ooxml`), and the shapes already written for the
// group moved into its drawing part, their pictures with them.
import { isGraphLayout, isRightToLeft } from '@gladoffice/diagram-core'
import {
  dataModelXml,
  definitionParts,
  drawingPartXml,
  relIdsXml,
  smartArtGuid,
  SMARTART_PARTS,
  type SmartArtPart,
} from '@gladoffice/diagram-core/ooxml'
import {
  effectsOf,
  syncDiagramText,
  type CanvasElement,
  type DiagramGroup,
} from '@gladoffice/artboard/model'
import {
  appendRawElements,
  elementSpid,
  escapeXmlAttr,
  nextCNvPrId,
  patchedElementXml,
  patchSlideXml,
  type OpenedPptx,
} from '@gladoffice/pptx-engine'
import { withAlt } from './alt-text'
import type { ExportNotice } from './export-paint'
import { emu } from './units'

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
const EMPTY_RELS = `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`
const enc = new TextEncoder()

/** a part's relationships, numbered from rId1 */
class Rels {
  list: string[] = []
  /** `target` as written in the slide's rels (already escaped) */
  add(type: string, target: string, external = false): string {
    const id = `rId${this.list.length + 1}`
    this.list.push(
      `<Relationship Id="${id}" Type="${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`,
    )
    return id
  }
  get xml() {
    return EMPTY_RELS.replace('</Relationships>', () => `${this.list.join('')}</Relationships>`)
  }
}

const relAttr = (rel: string, name: string) =>
  new RegExp(`\\b${name}="([^"]*)"`).exec(rel)?.[1] ?? ''

/** a picture as a shape filled with it: the drawing part holds shapes only */
function pictureAsShape(xml: string): string {
  const fill = /<p:blipFill\b[^>]*>([\s\S]*?)<\/p:blipFill>/.exec(xml)?.[1] ?? ''
  const spPr = /<p:spPr\b[^>]*>([\s\S]*?)<\/p:spPr>/.exec(xml)?.[1] ?? ''
  // the fill goes after the geometry, before the outline (CT_ShapeProperties order)
  const at = spPr.search(/<a:(noFill|solidFill|gradFill|blipFill|pattFill|grpFill|ln|effectLst)\b/)
  const cut = at < 0 ? spPr.length : at
  return `<p:sp><p:nvSpPr><p:cNvPr id="0" name=""/><p:cNvSpPr/></p:nvSpPr><p:spPr>${spPr.slice(0, cut)}<a:blipFill>${fill}</a:blipFill>${spPr.slice(cut)}</p:spPr></p:sp>`
}

/**
 * A written slide shape as a drawing shape at `dx`, `dy` EMU from the frame, its rels
 * moved by `move`; null for one the drawing part cannot hold.
 */
function drawingShape(
  xml: string,
  modelId: string,
  dx: number,
  dy: number,
  move: (id: string) => string | null,
): string | null {
  let lost = false
  const sp = (xml.startsWith('<p:pic') ? pictureAsShape(xml) : xml)
    .replace(/^<p:cxnSp\b/, '<p:sp')
    .replace(/<\/p:cxnSp>$/, '</p:sp>')
    .replace(/<(\/?)p:nvCxnSpPr\b/g, '<$1p:nvSpPr')
    .replace(/<p:cNvCxnSpPr\b[^>]*?(\/>|>[\s\S]*?<\/p:cNvCxnSpPr>)/, '<p:cNvSpPr/>')
    .replace(/\b(r:(?:embed|link|id))="([^"]*)"/g, (_m, attr: string, id: string) => {
      const moved = move(id)
      if (moved === null) lost = true
      return `${attr}="${moved ?? ''}"`
    })
  if (lost || !/^<p:sp[\s>]/.test(sp)) return null
  return sp
    .replace(/<p:nvPr\b[^>]*?(\/>|>[\s\S]*?<\/p:nvPr>)/, '')
    .replace(
      /<a:off x="(-?\d+)" y="(-?\d+)"\/>/,
      (_m, x: string, y: string) => `<a:off x="${Number(x) - dx}" y="${Number(y) - dy}"/>`,
    )
    .replace(/<(\/?)p:/g, '<$1dsp:')
    .replace(/^<dsp:sp\b/, () => `<dsp:sp modelId="${modelId}"`)
}

/** whether `el` is or holds a diagram: written as a frame, or named by `lostOutlines` */
export const holdsDiagram = (el: CanvasElement): boolean =>
  el.type === 'group' && (!!el.diagram || el.children.some(holdsDiagram))

/** an export note for each diagram among `elements` that was written as its shapes */
export function lostOutlines(
  page: number,
  elements: CanvasElement[],
  written: Array<{ el: CanvasElement; outline?: boolean }>,
): ExportNotice[] {
  const own = new Set(written.map((w) => w.el.id))
  const kept = new Set(written.filter((w) => w.outline).map((w) => w.el.id))
  return elements.flatMap((el): ExportNotice[] => {
    if (el.type !== 'group' || el.master || kept.has(el.id)) return []
    if (!el.diagram) return lostOutlines(page, el.children, written)
    // a group of its shapes is written with them, a frame alone
    const frame = own.has(el.id) && !el.children.some((c) => own.has(c.id))
    return frame ? [] : [{ page, kind: 'smartart-shapes', element: el.name ?? el.id }]
  })
}

/** a number none of the diagram parts has, of any kind */
const nextNumber = (opened: OpenedPptx) => {
  let n = 0
  for (const path of opened.archive.entries.keys()) {
    const m = /^ppt\/diagrams\/[a-z]+(\d+)\.xml$/i.exec(path)
    if (m) n = Math.max(n, Number(m[1]))
  }
  return n + 1
}

/**
 * Replace the shapes written for `group` (slide elements from `from` on; `children` says
 * which child each came from) with a SmartArt frame; returns its shape id, or null (the
 * shapes stay) when it cannot be written so.
 */
export function writeSmartArt(
  opened: OpenedPptx,
  index: number,
  group: DiagramGroup,
  from: number,
  children: ReadonlyArray<{ spid: number; el: CanvasElement }>,
): number | null {
  const slide = opened.deck.slides[index]!
  const { diagramParts } = group
  // PowerPoint has no such SmartArt; its connectors are what it can edit (docs/spec/diagrams.md)
  if (isGraphLayout(group.diagram.layout)) return null
  // a frame cannot be turned, and has no place for the links and animations of its shapes
  if (group.rotation) return null
  if (group.children.some((c) => c.link || effectsOf(c).length)) return null
  // PowerPoint draws from the outline: what was typed into the boxes goes into it
  // and which way its shapes run now, whatever that text says
  const diagram = { ...syncDiagramText(group), rtl: isRightToLeft(group.diagram) }
  const { archive } = opened
  const relsPath = slide.path.replace(/([^/]+)$/, '_rels/$1.rels')
  let rels = archive.readText(relsPath) ?? EMPTY_RELS
  const slideRel = (id: string) =>
    new RegExp(`<Relationship\\b[^>]*\\bId="${id}"[^>]*/>`).exec(rels)?.[0]
  const moved = new Set<string>()
  // a slide rel copied into a diagram part's rels: a picture (both parts sit one folder below
  // ppt/) or an outside address; a link to a slide would name a part that is not there
  const copy = (into: Rels, id: string) => {
    const rel = slideRel(id)
    if (!rel) return null
    const target = relAttr(rel, 'Target')
    const external = relAttr(rel, 'TargetMode') === 'External'
    if (!external && !target.startsWith('../media/')) return null
    moved.add(id)
    return into.add(relAttr(rel, 'Type'), target, external)
  }
  // the nodes a picture is of: a file's own drawing does not say, but fills a shape with it
  const picturedBy = (el?: CanvasElement) => {
    if (diagramParts) return el?.type === 'image' ? [diagramParts[el.id]] : []
    const src = el?.type === 'shape' && el.fillImage?.src
    return src ? diagram.nodes.filter((node) => node.picture === src).map((node) => node.id) : []
  }
  const n = nextNumber(opened)
  const drawingRels = new Rels()
  const dataRels = new Rels()
  const pictures = new Map<string, string>()
  const drawn: Array<string | null> = []
  for (const [i, el] of slide.elements.slice(from).entries()) {
    const xml = patchedElementXml(el)
    const embed = /\br:embed="([^"]*)"/.exec(xml)?.[1]
    for (const node of picturedBy(children.find((c) => c.spid === elementSpid(el))?.el)) {
      const rel = node && embed && !pictures.has(node) && copy(dataRels, embed)
      if (rel) pictures.set(node, rel)
    }
    drawn.push(
      drawingShape(xml, smartArtGuid(n, 0x100000 + i), emu(group.x), emu(group.y), (id) =>
        copy(drawingRels, id),
      ),
    )
  }
  if (!drawn.length || drawn.some((sp) => sp === null)) return null
  if (diagram.nodes.some((node) => node.picture && !pictures.has(node.id))) return null

  let rid = Math.max(0, ...[...rels.matchAll(/\bId="rId(\d+)"/g)].map((m) => Number(m[1])))
  let types = archive.readText('[Content_Types].xml') ?? ''
  const add = (part: SmartArtPart, xml: string, own?: Rels) => {
    const path = `ppt/diagrams/${part}${n}.xml`
    archive.entries.set(path, enc.encode(xml))
    if (own?.list.length)
      archive.entries.set(`ppt/diagrams/_rels/${part}${n}.xml.rels`, enc.encode(own.xml))
    types = types.replace(
      '</Types>',
      () => `<Override PartName="/${path}" ContentType="${SMARTART_PARTS[part].type}"/></Types>`,
    )
    const id = `rId${++rid}`
    rels = rels.replace(
      '</Relationships>',
      () =>
        `<Relationship Id="${id}" Type="${SMARTART_PARTS[part].rel}" Target="../diagrams/${part}${n}.xml"/></Relationships>`,
    )
    return id
  }
  const drawingRel = add('drawing', drawingPartXml(drawn as string[]), drawingRels)
  const defs = definitionParts(diagram)
  const dm = add('data', dataModelXml(diagram, n, drawingRel, pictures), dataRels)
  const lo = add('layout', defs.layout)
  const qs = add('quickStyle', defs.quickStyle)
  const cs = add('colors', defs.colors)
  slide.elements.splice(from)
  slide.structureDirty = true
  // a rel only the moved shapes used goes with them
  const rest = patchSlideXml(slide)
  for (const old of moved)
    if (!rest.includes(`"${old}"`)) rels = rels.replace(slideRel(old) ?? '\0', '')
  archive.entries.set(relsPath, enc.encode(rels))
  archive.entries.set('[Content_Types].xml', enc.encode(types))

  const id = nextCNvPrId(slide)
  const name = escapeXmlAttr(group.name ?? `Diagram ${id}`)
  const frame =
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="${name}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${emu(group.x)}" y="${emu(group.y)}"/><a:ext cx="${emu(group.width)}" cy="${emu(group.height)}"/></p:xfrm>` +
    `<a:graphic>${relIdsXml({ dm, lo, qs, cs })}</a:graphic></p:graphicFrame>`
  const done = appendRawElements(opened, index, [withAlt(frame, group)])
  const added = done?.slide.elements.at(-1)
  return added ? elementSpid(added) : null
}
