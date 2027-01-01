// SPDX-License-Identifier: Apache-2.0
// SmartArt parts, shared by PowerPoint and Word (docs/spec/smartart.md,
// SmartArt in opened files): a data part read into our diagram model when its layout is one
// of ours (the points of type node in their parOf order give the outline; anything else
// keeps the drawing passthrough), and the data, layout, quick style and colours parts
// written from it.
import { XMLParser } from 'fast-xml-parser'
import { rtlParagraphs } from '@gladoffice/platform/text-direction'
import {
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  isGraphLayout,
  isRightToLeft,
  normalizeDiagram,
  OFFICE_LAYOUTS,
  type Diagram,
  type DiagramLayout,
  type DiagramNode,
} from './model'
import { diagramDrawing, type DrawnShape } from './drawing'
import type { DiagramPalette } from './palette'

/** PowerPoint's built-in layout id (the uniqueId's last segment) of each of our layouts
 * (sources in docs/spec/smartart.md, Layouts) */
const LAYOUT_IDS: Record<DiagramLayout, string> = {
  'basic-list': 'default',
  'vertical-bullet-list': 'vList2',
  'basic-process': 'process1',
  'chevron-process': 'chevron1',
  'basic-cycle': 'cycle2',
  'org-chart': 'orgChart1',
  'basic-pyramid': 'pyramid1',
  'basic-matrix': 'matrix3',
  'basic-venn': 'venn1',
  radial: 'radial1',
  // Office has none of these: what it lays the outline out as (docs/spec/diagrams.md, Files)
  'mind-map': 'hierarchy2',
  'flowchart-down': 'process2',
  'flowchart-right': 'process1',
}

const EXACT = '<dgm:resizeHandles val="exact"/>'
const LEVELS = '<dgm:animLvl val="lvl"/>'
const BRANCHES = `<dgm:animOne val="branch"/>${LEVELS}`
/**
 * The root node of each built-in definition and its layout variables around `dir`, as Office
 * writes them on the node's presentation point: that is where a diagram says which way it runs.
 */
const ROOTS: Record<string, [name: string, before: string, after: string]> = {
  default: ['diagram', '', EXACT],
  vList2: ['linear', '', LEVELS + EXACT],
  process1: ['Name0', '', EXACT],
  process2: ['linearFlow', '', EXACT],
  chevron1: ['Name0', '', LEVELS + EXACT],
  cycle2: ['cycle', '', EXACT],
  orgChart1: [
    'hierChild1',
    '<dgm:orgChart val="1"/><dgm:chPref val="1"/>',
    `${BRANCHES}<dgm:resizeHandles/>`,
  ],
  hierarchy2: ['diagram', '<dgm:chPref val="1"/>', BRANCHES + EXACT],
  pyramid1: ['Name0', '', LEVELS + EXACT],
  matrix3: ['matrix', '<dgm:chMax val="1"/>', EXACT],
  venn1: ['compositeShape', '<dgm:chMax val="7"/>', EXACT],
  radial1: ['cycle', '<dgm:chMax val="1"/>', `<dgm:animLvl val="ctr"/>${EXACT}`],
}

const LAYOUTS: Record<string, DiagramLayout> = {
  ...Object.fromEntries(OFFICE_LAYOUTS.map((ours) => [LAYOUT_IDS[ours], ours])),
  hierarchy1: 'org-chart',
}

/** what the outline of a mind map or flowchart holds beside Office's, as JSON in an extension of
 * the data part; nodes by their point's modelId */
interface GraphData {
  layout: DiagramLayout
  rtl?: boolean
  nodes: Record<string, Pick<DiagramNode, 'kind' | 'label' | 'links' | 'collapsed'>>
}
const GRAPH_EXT = 'https://gladoffice.com/diagram'

function graphExtXml({ layout, nodes, rtl }: Diagram, idOf: (index: number) => string): string {
  if (!isGraphLayout(layout) && !nodes.some((n) => n.kind || n.label || n.links || n.collapsed))
    return ''
  const point = new Map(nodes.map((n, i) => [n.id, idOf(i)]))
  const data: GraphData = { layout, rtl, nodes: {} }
  for (const { id, kind, label, links, collapsed } of nodes)
    if (kind || label || links || collapsed)
      data.nodes[point.get(id)!] = {
        kind,
        label,
        collapsed,
        links: links?.map((l) => ({ ...l, to: point.get(l.to)! })),
      }
  return `<a:ext uri="${GRAPH_EXT}"><glad:diagram xmlns:glad="${GRAPH_EXT}">${escapeText(JSON.stringify(data))}</glad:diagram></a:ext>`
}

/** the extension's data, when the part still has the layout it was written with */
function graphData(model: Record<string, unknown>, layoutId: string): GraphData | undefined {
  const exts = (model['dgm:extLst'] as Record<string, unknown> | undefined)?.['a:ext']
  const ours = list(exts).find((e) => e['@_uri'] === GRAPH_EXT)?.['glad:diagram']
  const text = (ours as { '#text'?: unknown } | undefined)?.['#text']
  if (typeof text !== 'string') return undefined
  try {
    const data = JSON.parse(text) as GraphData
    return Object.hasOwn(LAYOUT_IDS, data.layout) &&
      LAYOUT_IDS[data.layout] === layoutId &&
      data.nodes &&
      typeof data.nodes === 'object'
      ? data
      : undefined
  } catch {
    return undefined
  }
}

// as the engine reads text: spaces at a run's ends matter, and "2026" stays a string
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: false,
  parseTagValue: false,
})
const list = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : v ? [v] : []) as Record<string, unknown>[]

// a soft line break and a field (a slide number, a date) hold text beside the runs: read as
// runs they keep their place, which the parsed tree loses
const asRuns = (xml: string) =>
  xml
    .replace(/<a:br\b[^>]*\/>|<a:br\b[^>]*>[\s\S]*?<\/a:br>/g, '<a:r><a:t>\n</a:t></a:r>')
    .replace(/<(\/?)a:fld\b[^>]*>/g, '<$1a:r>')

/** a point's text, its paragraphs joined by line breaks */
function textOf(pt: Record<string, unknown>): string {
  const body = pt['dgm:t'] as Record<string, unknown> | undefined
  return list(body?.['a:p'])
    .map((p) =>
      list(p['a:r'])
        .map((r) => {
          const t = r['a:t']
          return typeof t === 'object' && t
            ? String((t as { '#text'?: unknown })['#text'] ?? '')
            : String(t ?? '')
        })
        .join(''),
    )
    .join('\n')
}

/** the picture rel id a point's own fill names */
const embedOf = (pt: Record<string, unknown>): string | undefined => {
  const spPr = pt['dgm:spPr'] as Record<string, unknown> | undefined
  const fill = spPr?.['a:blipFill'] as Record<string, unknown> | undefined
  const blip = fill?.['a:blip'] as Record<string, unknown> | undefined
  const id = blip?.['@_r:embed']
  return typeof id === 'string' && id ? id : undefined
}

/** whether the root presentation point, the one that presents the document and has the variable,
 * turns the diagram round */
const saysReversed = (pts: Record<string, unknown>[], doc: unknown): boolean =>
  pts.some((p) => {
    const prSet = p['dgm:prSet'] as Record<string, unknown> | undefined
    const vars = prSet?.['dgm:presLayoutVars'] as Record<string, unknown> | undefined
    const dir = vars?.['dgm:dir'] as Record<string, unknown> | undefined
    return p['@_type'] === 'pres' && prSet?.['@_presAssocID'] === doc && dir?.['@_val'] === 'rev'
  })

/**
 * The diagram of a data part, or null when the layout is not ours, the part has no nodes or
 * holds more than a diagram of ours can (an edit would drop the rest). A node's picture is its point's fill, or (as PowerPoint writes a picture
 * placeholder) the fill of a presentation point associated with it; `picture` turns its
 * rel id into a picture source. One it cannot read makes the diagram null too.
 */
export function diagramFromData(
  xml: string,
  layoutId: string | undefined,
  picture: (relId: string) => string | undefined = () => undefined,
): Diagram | null {
  let model: Record<string, unknown> | undefined
  try {
    model = parser.parse(asRuns(xml))?.['dgm:dataModel']
  } catch {
    return null
  }
  const graph = model && layoutId ? graphData(model, layoutId) : undefined
  const layout =
    graph?.layout ?? (layoutId && Object.hasOwn(LAYOUTS, layoutId) ? LAYOUTS[layoutId] : undefined)
  if (!layout) return null
  const pts = list((model?.['dgm:ptLst'] as Record<string, unknown> | undefined)?.['dgm:pt'])
  const doc = pts.find((p) => p['@_type'] === 'doc')?.['@_modelId']
  // a point's type defaults to node
  const nodes = new Map(
    pts
      .filter((p) => p['@_type'] === undefined || p['@_type'] === 'node' || p['@_type'] === 'asst')
      .map((p) => [String(p['@_modelId']), p]),
  )
  const children = new Map<string, { id: string; ord: number }[]>()
  for (const c of list(
    (model?.['dgm:cxnLst'] as Record<string, unknown> | undefined)?.['dgm:cxn'],
  )) {
    if ((c['@_type'] ?? 'parOf') !== 'parOf' || !nodes.has(String(c['@_destId']))) continue
    const src = String(c['@_srcId'])
    if (!children.has(src)) children.set(src, [])
    children.get(src)!.push({ id: String(c['@_destId']), ord: Number(c['@_srcOrd']) || 0 })
  }
  const embeds = new Map<string, string>()
  for (const p of pts) {
    const embed = embedOf(p)
    const prSet = p['dgm:prSet'] as Record<string, unknown> | undefined
    const owner = nodes.has(String(p['@_modelId']))
      ? String(p['@_modelId'])
      : String(prSet?.['@_presAssocID'] ?? '')
    if (embed && nodes.has(owner) && !embeds.has(owner)) embeds.set(owner, embed)
  }
  const out: Diagram['nodes'] = []
  /** a point's node id */
  const seen = new Map<string, string>()
  let fits = true
  const walk = (id: string, level: number) => {
    for (const k of (children.get(id) ?? []).sort((a, b) => a.ord - b.ord)) {
      if (seen.has(k.id)) continue
      if (level > MAX_DIAGRAM_LEVEL || out.length >= MAX_DIAGRAM_NODES) {
        fits = false
        return
      }
      const embed = embeds.get(k.id)
      const src = embed ? picture(embed) : undefined
      if (embed && !src) fits = false
      seen.set(k.id, `n${out.length + 1}`)
      out.push({
        id: seen.get(k.id)!,
        text: textOf(nodes.get(k.id)!),
        level,
        ...(src ? { picture: src } : {}),
      })
      walk(k.id, level + 1)
    }
  }
  if (doc !== undefined) walk(String(doc), 0)
  const node = new Map(out.map((n) => [n.id, n]))
  if (graph)
    for (const [point, id] of seen) {
      const more = Object.hasOwn(graph.nodes, point) ? graph.nodes[point] : undefined
      if (!more || typeof more !== 'object') continue
      const links = Array.isArray(more.links) ? more.links : undefined
      Object.assign(node.get(id)!, {
        kind: more.kind,
        label: more.label,
        collapsed: more.collapsed,
        links: links?.map((l) => ({ ...l, to: seen.get(String(l?.to)) })),
      })
    }
  if (!fits || !out.length) return null
  const diagram: Diagram = { layout, nodes: out }
  // the field only where the file goes against its text, so that a new text may still turn it
  const reversed = saysReversed(pts, doc)
  if (isGraphLayout(layout)) diagram.rtl = graph?.rtl
  else if (reversed !== isRightToLeft(diagram)) diagram.rtl = reversed
  return normalizeDiagram(diagram)
}

const DGM_NS = 'http://schemas.openxmlformats.org/drawingml/2006/diagram'
const DSP_NS = 'http://schemas.microsoft.com/office/drawing/2008/diagram'
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const OFFICEART = 'urn:microsoft.com/office/officeart/2005/8'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'

const dml = (t: string) => `application/vnd.openxmlformats-officedocument.drawingml.${t}+xml`

/** each part (its file name stem): content type and relationship type */
export const SMARTART_PARTS = {
  data: { type: dml('diagramData'), rel: `${R}/diagramData` },
  layout: { type: dml('diagramLayout'), rel: `${R}/diagramLayout` },
  quickStyle: { type: dml('diagramStyle'), rel: `${R}/diagramQuickStyle` },
  colors: { type: dml('diagramColors'), rel: `${R}/diagramColors` },
  drawing: {
    type: 'application/vnd.ms-office.drawingml.diagramDrawing+xml',
    rel: 'http://schemas.microsoft.com/office/2007/relationships/diagramDrawing',
  },
} as const
export type SmartArtPart = keyof typeof SMARTART_PARTS

// XML 1.0 cannot hold these; PowerPoint copies a soft line break as U+000B
// eslint-disable-next-line no-control-regex -- the characters XML 1.0 cannot hold
const XML_INVALID = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g
const escapeText = (s: string) =>
  s.replace(XML_INVALID, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// the schema's GUID pattern takes upper-case hex only
export const smartArtGuid = (n: number, i: number) =>
  `{${n.toString(16).padStart(8, '0')}-0000-4000-8000-${i.toString(16).padStart(12, '0')}}`.toUpperCase()

function textBody(text: string): string {
  const lines = text.split('\n')
  const rtl = rtlParagraphs(lines)
  const paras = lines.map((line, i) => {
    const pPr = rtl[i] ? '<a:pPr rtl="1"/>' : ''
    return line
      ? `<a:p>${pPr}<a:r><a:rPr lang="en-US"/><a:t>${escapeText(line)}</a:t></a:r></a:p>`
      : `<a:p>${pPr}<a:endParaRPr lang="en-US"/></a:p>`
  })
  return `<dgm:t><a:bodyPr/><a:lstStyle/>${paras.join('')}</dgm:t>`
}

const blipFill = (rel: string) =>
  `<a:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`

/**
 * The data part: a doc point, a node point per node (its picture, by `pictures` rel id, as
 * its fill) with its parOf connection in outline order, and the drawing part's rel id.
 */
export function dataModelXml(
  diagram: Diagram,
  n: number,
  drawingRel: string,
  pictures: ReadonlyMap<string, string> = new Map(),
): string {
  const doc = smartArtGuid(n, 0)
  const pts = [
    `<dgm:pt modelId="${doc}" type="doc"><dgm:prSet loTypeId="${OFFICEART}/layout/${LAYOUT_IDS[diagram.layout]}" loCatId="" qsTypeId="${OFFICEART}/quickstyle/simple1" qsCatId="simple" csTypeId="${OFFICEART}/colors/accent1_2" csCatId="accent1"/><dgm:spPr/>${textBody('')}</dgm:pt>`,
  ]
  const cxns: string[] = []
  const parents: string[] = [doc]
  const order = new Map<string, number>()
  diagram.nodes.forEach((node, i) => {
    const id = smartArtGuid(n, 4 * i + 1)
    const [par, sib, cxn] = [4 * i + 2, 4 * i + 3, 4 * i + 4].map((k) => smartArtGuid(n, k))
    parents.length = node.level + 1
    const parent = parents[node.level]!
    parents.push(id)
    const ord = order.get(parent) ?? 0
    order.set(parent, ord + 1)
    const picture = pictures.get(node.id)
    pts.push(
      `<dgm:pt modelId="${id}"><dgm:prSet phldrT="[Text]"/><dgm:spPr>${picture ? blipFill(picture) : ''}</dgm:spPr>${textBody(node.text)}</dgm:pt>`,
      `<dgm:pt modelId="${par}" type="parTrans" cxnId="${cxn}"><dgm:prSet/><dgm:spPr/>${textBody('')}</dgm:pt>`,
      `<dgm:pt modelId="${sib}" type="sibTrans" cxnId="${cxn}"><dgm:prSet/><dgm:spPr/>${textBody('')}</dgm:pt>`,
    )
    cxns.push(
      `<dgm:cxn modelId="${cxn}" srcId="${parent}" destId="${id}" srcOrd="${ord}" destOrd="0" parTransId="${par}" sibTransId="${sib}"/>`,
    )
  })
  if (isRightToLeft(diagram)) {
    const layout = LAYOUT_IDS[diagram.layout]
    const [name, before, after] = ROOTS[layout]!
    const [root, cxn] = [1, 2].map((k) => smartArtGuid(n, 4 * diagram.nodes.length + k))
    pts.push(
      `<dgm:pt modelId="${root}" type="pres"><dgm:prSet presAssocID="${doc}" presName="${name}" presStyleCnt="0"><dgm:presLayoutVars>${before}<dgm:dir val="rev"/>${after}</dgm:presLayoutVars></dgm:prSet><dgm:spPr/></dgm:pt>`,
    )
    cxns.push(
      `<dgm:cxn modelId="${cxn}" type="presOf" srcId="${doc}" destId="${root}" srcOrd="0" destOrd="0" presId="${OFFICEART}/layout/${layout}"/>`,
    )
  }
  return (
    `${HEAD}<dgm:dataModel xmlns:dgm="${DGM_NS}" xmlns:a="${A}" xmlns:r="${R}">` +
    `<dgm:ptLst>${pts.join('')}</dgm:ptLst><dgm:cxnLst>${cxns.join('')}</dgm:cxnLst><dgm:bg/><dgm:whole/>` +
    `<dgm:extLst><a:ext uri="http://schemas.microsoft.com/office/drawing/2008/diagram"><dsp:dataModelExt xmlns:dsp="${DSP_NS}" relId="${drawingRel}" minVer="http://schemas.openxmlformats.org/drawingml/2006/diagram"/></a:ext>${graphExtXml(diagram, (i) => smartArtGuid(n, 4 * i + 1))}</dgm:extLst>` +
    '</dgm:dataModel>'
  )
}

// the parts the schema asks of each definition (a style needs one label)
const BODY: Record<string, string> = {
  layoutDef: '<dgm:layoutNode name="diagram"/>',
  styleDef: '<dgm:styleLbl name="node0"/>',
  colorsDef: '',
}

// a definition by its uniqueId only: Office's own definitions are not ours to ship
const definition = (root: string, uniqueId: string, cat: string) =>
  `${HEAD}<dgm:${root} xmlns:dgm="${DGM_NS}" xmlns:a="${A}" uniqueId="${uniqueId}"><dgm:title val=""/><dgm:desc val=""/><dgm:catLst><dgm:cat type="${cat}" pri="1000"/></dgm:catLst>${BODY[root]}</dgm:${root}>`

/** the layout, quick style and colours parts: Office's built-ins, by uniqueId */
export const definitionParts = (diagram: Diagram) => ({
  layout: definition('layoutDef', `${OFFICEART}/layout/${LAYOUT_IDS[diagram.layout]}`, 'list'),
  quickStyle: definition('styleDef', `${OFFICEART}/quickstyle/simple1`, 'simple'),
  colors: definition('colorsDef', `${OFFICEART}/colors/accent1_2`, 'accent1'),
})

/** the drawing part around its `dsp:sp` shapes */
export const drawingPartXml = (shapes: readonly string[]) =>
  `${HEAD}<dsp:drawing xmlns:dgm="${DGM_NS}" xmlns:dsp="${DSP_NS}" xmlns:a="${A}" xmlns:r="${R}"><dsp:spTree><dsp:nvGrpSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvGrpSpPr/></dsp:nvGrpSpPr><dsp:grpSpPr/>${shapes.join('')}</dsp:spTree></dsp:drawing>`

const EMU = 9525
const emu = (px: number) => Math.round(px * EMU)

function geometryXml(s: DrawnShape, cx: number, cy: number): string {
  if (!s.points) return `<a:prstGeom prst="${s.prst ?? 'rect'}"><a:avLst/></a:prstGeom>`
  const pt = ([x, y]: [number, number]) =>
    `<a:pt x="${Math.round(x * cx)}" y="${Math.round(y * cy)}"/>`
  const [first, ...rest] = s.points
  const path = first
    ? `<a:moveTo>${pt(first)}</a:moveTo>${rest.map((p) => `<a:lnTo>${pt(p)}</a:lnTo>`).join('')}<a:close/>`
    : ''
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${cx}" h="${cy}">${path}</a:path></a:pathLst></a:custGeom>`
}

/** flat drawn shapes (diagram-core `diagramDrawing`) as the drawing part's `dsp:sp` shapes */
export function drawingShapesXml(
  shapes: readonly DrawnShape[],
  n: number,
  pictures: ReadonlyMap<string, string> = new Map(),
): string[] {
  return shapes.map((s, i) => {
    const [cx, cy] = [emu(s.wPx), emu(s.hPx)]
    const rot =
      (s.rotDeg ? ` rot="${Math.round(s.rotDeg * 60000)}"` : '') + (s.flipH ? ' flipH="1"' : '')
    const alpha =
      s.fillAlpha !== undefined ? `<a:alpha val="${Math.round(s.fillAlpha * 100000)}"/>` : ''
    const picture = s.imageDataUrl && s.nodeId ? pictures.get(s.nodeId) : undefined
    const fill = picture
      ? `<a:blipFill><a:blip r:embed="${picture}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`
      : s.fillHex
        ? `<a:solidFill><a:srgbClr val="${s.fillHex}">${alpha}</a:srgbClr></a:solidFill>`
        : '<a:noFill/>'
    const ln = s.lnHex
      ? `<a:ln w="${emu(s.lnWPx ?? 1)}"><a:solidFill><a:srgbClr val="${s.lnHex}"/></a:solidFill></a:ln>`
      : '<a:ln><a:noFill/></a:ln>'
    const algn = s.align === 'left' ? 'l' : s.align === 'right' ? 'r' : 'ctr'
    const at = `<a:off x="${emu(s.xPx)}" y="${emu(s.yPx)}"/><a:ext cx="${cx}" cy="${cy}"/>`
    const size = Math.round((s.fontSizePt ?? 12) * 100)
    const body = s.texts
      ? `<dsp:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${algn === 'ctr' ? 'ctr' : 't'}"/><a:lstStyle/>${s.texts
          .map(
            (line, i) =>
              `<a:p><a:pPr algn="${algn}"${s.paras?.[i]?.rtl ? ' rtl="1"' : ''}/>${
                line
                  ? `<a:r><a:rPr lang="en-US" sz="${size}"><a:solidFill><a:srgbClr val="${s.textColorHex ?? '000000'}"/></a:solidFill></a:rPr><a:t>${escapeText(line)}</a:t></a:r>`
                  : `<a:endParaRPr lang="en-US" sz="${size}"/>`
              }</a:p>`,
          )
          .join('')}</dsp:txBody><dsp:txXfrm>${at}</dsp:txXfrm>`
      : ''
    return (
      `<dsp:sp modelId="${smartArtGuid(n, 0x100000 + i)}"><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>` +
      `<dsp:spPr><a:xfrm${rot}>${at}</a:xfrm>${geometryXml(s, cx, cy)}${fill}${ln}</dsp:spPr>` +
      `<dsp:style><a:lnRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:lnRef><a:fillRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:fillRef><a:effectRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:effectRef><a:fontRef idx="minor"/></dsp:style>` +
      `${body}</dsp:sp>`
    )
  })
}

/**
 * Every part of a diagram drawn by our own layout in a `wPx` × `hPx` box (Word's writer;
 * Slides draws its own shapes): the data part names the drawing by `drawingRel`; a node's
 * picture is rel `pictures.get(nodeId)` in both the data and the drawing part's own rels.
 */
export function smartArtPartXmls(
  diagram: Diagram,
  n: number,
  wPx: number,
  hPx: number,
  drawingRel: string,
  pictures: ReadonlyMap<string, string> = new Map(),
  palette?: DiagramPalette,
): Record<SmartArtPart, string> {
  const shapes = diagramDrawing(diagram, wPx, hPx, palette)
  return {
    data: dataModelXml(diagram, n, drawingRel, pictures),
    ...definitionParts(diagram),
    drawing: drawingPartXml(drawingShapesXml(shapes, n, pictures)),
  }
}

/** the graphic data of a drawing frame naming the four parts by rel id */
export const relIdsXml = (ids: { dm: string; lo: string; qs: string; cs: string }) =>
  `<a:graphicData uri="${DGM_NS}"><dgm:relIds xmlns:dgm="${DGM_NS}" xmlns:r="${R}" r:dm="${ids.dm}" r:lo="${ids.lo}" r:qs="${ids.qs}" r:cs="${ids.cs}"/></a:graphicData>`
