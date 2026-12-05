// SPDX-License-Identifier: Apache-2.0
// Office 365 3D models (docs/spec/pptx-3d.md, docs/spec/docs-model3d.md): the am3d:model3d
// graphic frame inside mc:AlternateContent, with a picture in mc:Fallback for programs
// without 3D, in a PowerPoint slide or a Word document. Reading and writing only, on
// strings and bytes: no DOM, no rendering. Moved from packages/pptx-artboard.
import { XMLParser } from 'fast-xml-parser'
import { partPath } from '@gladoffice/platform/part-path'
import { escapeMarkup } from '@gladoffice/platform/escape'

export const AM3D_NS = 'http://schemas.microsoft.com/office/drawing/2017/model3d'
export const MODEL3D_REL_TYPE = 'http://schemas.microsoft.com/office/2017/06/relationships/model3d'
export const IMAGE_REL_TYPE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
export const GLB_CONTENT_TYPE = 'model/gltf-binary'
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006'

export type Vec3 = [number, number, number]
/** A rational n/d (am3d's CT_PositiveRatio, DrawingML's CT_Ratio). */
export interface Ratio {
  n: number
  d: number
}
/** a:scrgbClr (percentages in 1000ths), a:srgbClr, or any other colour kept as XML. */
export type Model3dColor =
  | { type: 'scrgb'; r: number; g: number; b: number }
  | { type: 'srgb'; val: string }
  | { type: 'raw'; xml: string }

export interface Model3dCamera {
  /** EMU; 36,000,000 EMU = 1 m */
  pos: Vec3
  up: Vec3
  lookAt: Vec3
  /** fov: vertical field of view in 60,000ths of a degree */
  projection: { type: 'perspective'; fov: number } | { type: 'orthographic'; size: Ratio }
}

export interface Model3dTransform {
  meterPerModelUnit?: Ratio
  /** EMU */
  preTrans?: Vec3
  scale?: [Ratio, Ratio, Ratio]
  /** ax, ay, az in 60,000ths of a degree */
  rot?: Vec3
  /** EMU */
  postTrans?: Vec3
}

export type Model3dLight =
  | {
      type: 'point'
      color: Model3dColor
      intensity: Ratio
      pos: Vec3
      rad: number
      enabled?: boolean
    }
  | {
      type: 'spot'
      color: Model3dColor
      intensity: Ratio
      pos: Vec3
      lookAt: Vec3
      rad: number
      spotAng: number
      enabled?: boolean
    }
  | {
      type: 'directional'
      color: Model3dColor
      illuminance: Ratio
      pos: Vec3
      lookAt: Vec3
      angularRad: number
      enabled?: boolean
    }
  | { type: 'unknown' }

export interface Model3d {
  /** cNvPr id, shared by the Choice frame and the Fallback picture */
  id: number
  name: string
  descr?: string
  /** the graphic frame on the slide, EMU; rot in 60,000ths of a degree */
  frame: { x: number; y: number; cx: number; cy: number; rot?: number }
  /** the .glb part, e.g. ppt/media/model3d1.glb */
  glbPartPath: string
  /** the picture of mc:Fallback's p:pic (and of am3d:raster unless rasterPicturePath says otherwise) */
  fallbackPicturePath: string
  /** am3d:raster's picture when it is not the fallback picture */
  rasterPicturePath?: string
  /** the renderer that drew the raster picture */
  raster?: { rName: string; rVer: string }
  camera: Model3dCamera
  transform: Model3dTransform
  viewport: { type: 'object'; size: number } | { type: 'window' }
  ambientLight?: { color: Model3dColor; illuminance: Ratio; enabled?: boolean }
  lights: Model3dLight[]
  /** am3d:spPr content beyond its frame-sized a:xfrm and rect geometry, verbatim */
  spPrExtra?: string
  /** am3d:attrSrcUrl, verbatim */
  attrSrcUrl?: string
  /** am3d:extLst (embedded animations, poster frame), verbatim */
  extLst?: string
}

// ── reading ───────────────────────────────────────────────────────────

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
})

const int = (v: unknown, fallback = 0): number => {
  const n = parseInt(String(v ?? ''), 10)
  return Number.isFinite(n) ? n : fallback
}
const bool = (v: unknown): boolean | undefined =>
  v === undefined ? undefined : v === '1' || v === 'true'
/**
 * A node of the parser's tree: attributes (`@_name`) and child elements by name. An attribute
 * is a string at run time; the readers here only pass it through `int`, `bool` or `String`.
 */
interface XmlNode {
  readonly [name: string]: XmlNode | undefined
}
const first = (v: XmlNode | XmlNode[] | undefined): XmlNode | undefined =>
  Array.isArray(v) ? v[0] : v
const point = (n: XmlNode | undefined): Vec3 => [int(n?.['@_x']), int(n?.['@_y']), int(n?.['@_z'])]
const vector = (n: XmlNode | undefined): Vec3 => [
  int(n?.['@_dx']),
  int(n?.['@_dy']),
  int(n?.['@_dz']),
]
const ratio = (n: XmlNode | undefined): Ratio => ({ n: int(n?.['@_n']), d: int(n?.['@_d'], 1) })

/** The element `<tag …>…</tag>` or `<tag …/>` at the first match of `tag` in xml, verbatim. */
function element(xml: string, tag: string, from = 0): { xml: string; start: number } | null {
  const open = new RegExp(`<${tag}(?=[\\s/>])`, 'g')
  open.lastIndex = from
  const m = open.exec(xml)
  if (!m) return null
  const tagEnd = xml.indexOf('>', m.index)
  if (tagEnd < 0) return null
  if (xml[tagEnd - 1] === '/') return { xml: xml.slice(m.index, tagEnd + 1), start: m.index }
  // nested elements of the same name do not occur in the parts read here
  const close = xml.indexOf(`</${tag}>`, tagEnd)
  if (close < 0) return null
  return { xml: xml.slice(m.index, close + tag.length + 3), start: m.index }
}

/** Inner XML of a verbatim element. */
const inner = (el: string): string => {
  if (el.endsWith('/>') && !el.includes('</')) return ''
  return el.slice(el.indexOf('>') + 1, el.lastIndexOf('</'))
}

/** Writes every prefix bound to the am3d namespace as `am3d:`. */
function normalisePrefix(xml: string): string {
  const m = new RegExp(`xmlns:([A-Za-z_][\\w.-]*)="${AM3D_NS.replaceAll('.', '\\.')}"`).exec(xml)
  if (!m || m[1] === 'am3d') return xml
  const p = m[1]!
  return xml.replace(new RegExp(`(</?)${p}:`, 'g'), '$1am3d:').replace(`xmlns:${p}=`, 'xmlns:am3d=')
}

function color(clrXml: string | undefined): Model3dColor {
  const body = clrXml ? inner(clrXml).trim() : ''
  const scrgb = /^<a:scrgbClr\s+r="(-?\d+)"\s+g="(-?\d+)"\s+b="(-?\d+)"\s*\/>$/.exec(body)
  if (scrgb) return { type: 'scrgb', r: +scrgb[1]!, g: +scrgb[2]!, b: +scrgb[3]! }
  const srgb = /^<a:srgbClr\s+val="([0-9A-Fa-f]{6})"\s*\/>$/.exec(body)
  if (srgb) return { type: 'srgb', val: srgb[1]!.toUpperCase() }
  return { type: 'raw', xml: body }
}

function light(xml: string): Model3dLight {
  const tag = /^<am3d:(\w+)/.exec(xml)![1]
  const node = first(parser.parse(xml)[`am3d:${tag}`]) ?? {}
  const clr = color(element(xml, 'am3d:clr')?.xml)
  const enabled = bool(node['@_enabled'])
  const on = enabled === undefined ? {} : { enabled }
  switch (tag) {
    case 'ptLight':
      return {
        type: 'point',
        color: clr,
        intensity: ratio(node['am3d:intensity']),
        pos: point(node['am3d:pos']),
        rad: int(node['@_rad']),
        ...on,
      }
    case 'spotLight':
      return {
        type: 'spot',
        color: clr,
        intensity: ratio(node['am3d:intensity']),
        pos: point(node['am3d:pos']),
        lookAt: point(node['am3d:lookAt']),
        rad: int(node['@_rad']),
        spotAng: int(node['@_spotAng']),
        ...on,
      }
    case 'dirLight':
      return {
        type: 'directional',
        color: clr,
        illuminance: ratio(node['am3d:illuminance']),
        pos: point(node['am3d:pos']),
        lookAt: point(node['am3d:lookAt']),
        angularRad: int(node['@_angularRad']),
        ...on,
      }
    default:
      return { type: 'unknown' }
  }
}

/** Relationship id → package path, from a part's .rels XML (elements with or without a prefix). */
export function readRelationships(relsXml: string, fromPart: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of relsXml.matchAll(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g)) {
    const attrs = Object.fromEntries(
      // attributes in double or single quotes (XML allows either)
      [...m[0].matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((a) => [
        a[1]!,
        (a[2] ?? a[3])!,
      ]),
    )
    if (!attrs.Id || !attrs.Target || attrs.TargetMode === 'External') continue
    const path = partPath(fromPart, attrs.Target.replaceAll('&amp;', '&'))
    if (path) out.set(attrs.Id, path)
  }
  return out
}

function frameOf(xfrm: XmlNode | undefined): Model3d['frame'] {
  const off = xfrm?.['a:off']
  const ext = xfrm?.['a:ext']
  const rot = int(xfrm?.['@_rot'])
  return {
    x: int(off?.['@_x']),
    y: int(off?.['@_y']),
    cx: int(ext?.['@_cx']),
    cy: int(ext?.['@_cy']),
    ...(rot ? { rot } : {}),
  }
}

/** True when an mc:AlternateContent (or p:graphicFrame) holds an am3d:model3d. */
export function isModel3d(xml: string): boolean {
  return xml.includes(AM3D_NS) && /<(?:[\w.-]+:)?model3d\b/.test(xml)
}

/**
 * The 3D model of a slide's mc:AlternateContent block (or its bare p:graphicFrame), or
 * null when it holds none. Relationship ids resolve through the slide's .rels, or through
 * `targets` when the caller has read them already (once for many models).
 */
export function readModel3d(
  xml: string,
  rels: { slidePath: string; relsXml: string; targets?: ReadonlyMap<string, string> },
): Model3d | null {
  if (!isModel3d(xml)) return null
  const src = normalisePrefix(xml)
  const targets = rels.targets ?? readRelationships(rels.relsXml, rels.slidePath)
  // PowerPoint's p:graphicFrame, or Word's wp:inline / wp:anchor (the Choice's comes first)
  const frameTag = (['p:graphicFrame', 'wp:inline', 'wp:anchor'] as const).find((tag) =>
    element(src, tag),
  )
  const frameEl = frameTag ? element(src, frameTag) : null
  const modelEl = element(src, 'am3d:model3d')
  if (!frameTag || !frameEl || !modelEl) return null
  const frameNode = first(parser.parse(frameEl.xml)[frameTag]) ?? {}
  const word = frameTag !== 'p:graphicFrame'
  const cNvPr = (word ? frameNode['wp:docPr'] : frameNode['p:nvGraphicFramePr']?.['p:cNvPr']) ?? {}
  const modelXml = modelEl.xml
  const model = first(parser.parse(modelXml)['am3d:model3d']) ?? {}
  const glbPartPath = targets.get(String(model['@_r:embed'] ?? '')) ?? ''
  if (!glbPartPath) return null

  // the fallback picture (mc:Fallback/p:pic), else the raster picture
  const fallbackEl = element(src, 'mc:Fallback')
  const fbBlip = fallbackEl ? /<a:blip\b[^>]*\br:embed="([^"]*)"/.exec(fallbackEl.xml) : null
  const rasterEl = element(modelXml, 'am3d:raster')
  const rasterBlip = rasterEl ? /<am3d:blip\b[^>]*\br:embed="([^"]*)"/.exec(rasterEl.xml) : null
  const rasterPath = rasterBlip ? targets.get(rasterBlip[1]!) : undefined
  const fallbackPicturePath = (fbBlip && targets.get(fbBlip[1]!)) || rasterPath || ''

  const cam = model['am3d:camera'] ?? {}
  const persp = cam['am3d:perspective']
  const camera: Model3dCamera = {
    pos: point(cam['am3d:pos']),
    up: vector(cam['am3d:up']),
    lookAt: point(cam['am3d:lookAt']),
    projection: persp
      ? { type: 'perspective', fov: int(persp['@_fov']) }
      : { type: 'orthographic', size: ratio(cam['am3d:orthographic']?.['am3d:sz']) },
  }

  const tr = model['am3d:trans'] ?? {}
  const transform: Model3dTransform = {}
  if (tr['am3d:meterPerModelUnit'])
    transform.meterPerModelUnit = ratio(tr['am3d:meterPerModelUnit'])
  if (tr['am3d:preTrans']) transform.preTrans = vector(tr['am3d:preTrans'])
  if (tr['am3d:scale']) {
    const s = tr['am3d:scale']
    transform.scale = [ratio(s['am3d:sx']), ratio(s['am3d:sy']), ratio(s['am3d:sz'])]
  }
  if (tr['am3d:rot'] !== undefined) {
    const r = tr['am3d:rot'] || {}
    transform.rot = [int(r['@_ax']), int(r['@_ay']), int(r['@_az'])]
  }
  if (tr['am3d:postTrans']) transform.postTrans = vector(tr['am3d:postTrans'])

  const objViewport = model['am3d:objViewport']
  const viewport: Model3d['viewport'] =
    objViewport !== undefined
      ? { type: 'object', size: int(objViewport?.['@_viewportSz']) }
      : { type: 'window' }

  const out: Model3d = {
    id: int(cNvPr['@_id']),
    name: String(cNvPr['@_name'] ?? ''),
    frame: word
      ? {
          x: 0,
          y: 0,
          cx: int(frameNode['wp:extent']?.['@_cx']),
          cy: int(frameNode['wp:extent']?.['@_cy']),
        }
      : frameOf(frameNode['p:xfrm']),
    glbPartPath,
    fallbackPicturePath,
    camera,
    transform,
    viewport,
    lights: [],
  }
  if (cNvPr['@_descr'] !== undefined) out.descr = String(cNvPr['@_descr'])
  if (rasterPath && rasterPath !== fallbackPicturePath) out.rasterPicturePath = rasterPath
  if (rasterEl) {
    const r = first(parser.parse(rasterEl.xml)['am3d:raster']) ?? {}
    out.raster = { rName: String(r['@_rName'] ?? ''), rVer: String(r['@_rVer'] ?? '') }
  }

  const amb = element(modelXml, 'am3d:ambientLight')
  if (amb) {
    const node = first(parser.parse(amb.xml)['am3d:ambientLight']) ?? {}
    const enabled = bool(node['@_enabled'])
    out.ambientLight = {
      color: color(element(amb.xml, 'am3d:clr')?.xml),
      illuminance: ratio(node['am3d:illuminance']),
      ...(enabled === undefined ? {} : { enabled }),
    }
  }
  // lights in document order (a choice that repeats, so kinds interleave)
  for (const m of modelXml.matchAll(/<am3d:(ptLight|spotLight|dirLight|unkLight)(?=[\s/>])/g)) {
    const el = element(modelXml, `am3d:${m[1]}`, m.index)
    if (el) out.lights.push(light(el.xml))
  }

  const spPr = element(modelXml, 'am3d:spPr')
  if (spPr) {
    const extra = inner(spPr.xml)
      .replace(/<a:xfrm\b[\s\S]*?<\/a:xfrm>|<a:xfrm\b[^>]*\/>/, '')
      .replace(/<a:prstGeom\s+prst="rect"\s*(?:\/>|>\s*(?:<a:avLst\s*\/>)?\s*<\/a:prstGeom>)/, '')
      .trim()
    if (extra) out.spPrExtra = extra
  }
  const attr = element(modelXml, 'am3d:attrSrcUrl')
  if (attr) out.attrSrcUrl = attr.xml
  // the model's own extLst: the one after am3d:trans (camera and trans have their own)
  const transEnd = element(modelXml, 'am3d:trans')
  const ext = element(modelXml, 'am3d:extLst', transEnd ? transEnd.start + transEnd.xml.length : 0)
  if (ext && !/<am3d:(?:objViewport|winViewport)\b/.test(modelXml.slice(0, ext.start)))
    out.extLst = inner(ext.xml)
  return out
}

// ── writing ───────────────────────────────────────────────────────────
const i = (n: number): string => String(Math.round(n))
const pt = (tag: string, v: Vec3) => `<am3d:${tag} x="${i(v[0])}" y="${i(v[1])}" z="${i(v[2])}"/>`
const vec = (tag: string, v: Vec3) =>
  `<am3d:${tag} dx="${i(v[0])}" dy="${i(v[1])}" dz="${i(v[2])}"/>`
const rat = (tag: string, r: Ratio) => `<am3d:${tag} n="${i(r.n)}" d="${i(r.d)}"/>`
const en = (enabled: boolean | undefined) =>
  enabled === undefined ? '' : ` enabled="${enabled ? '1' : '0'}"`

function colorXml(c: Model3dColor): string {
  const body =
    c.type === 'scrgb'
      ? `<a:scrgbClr r="${i(c.r)}" g="${i(c.g)}" b="${i(c.b)}"/>`
      : c.type === 'srgb'
        ? `<a:srgbClr val="${escapeMarkup(c.val)}"/>`
        : c.xml
  return `<am3d:clr>${body}</am3d:clr>`
}

function lightXml(l: Model3dLight): string {
  switch (l.type) {
    case 'point':
      return (
        `<am3d:ptLight rad="${i(l.rad)}"${en(l.enabled)}>` +
        colorXml(l.color) +
        rat('intensity', l.intensity) +
        pt('pos', l.pos) +
        '</am3d:ptLight>'
      )
    case 'spot':
      return (
        `<am3d:spotLight rad="${i(l.rad)}" spotAng="${i(l.spotAng)}"${en(l.enabled)}>` +
        colorXml(l.color) +
        rat('intensity', l.intensity) +
        pt('pos', l.pos) +
        pt('lookAt', l.lookAt) +
        '</am3d:spotLight>'
      )
    case 'directional':
      return (
        `<am3d:dirLight angularRad="${i(l.angularRad)}"${en(l.enabled)}>` +
        colorXml(l.color) +
        rat('illuminance', l.illuminance) +
        pt('pos', l.pos) +
        pt('lookAt', l.lookAt) +
        '</am3d:dirLight>'
      )
    default:
      return '<am3d:unkLight/>'
  }
}

/**
 * The lighting of a new 3D model: the ambient light and the three point lights of
 * Microsoft's Open XML SDK sample (unverified as PowerPoint's or Word's own default).
 */
export const SDK_AMBIENT: NonNullable<Model3d['ambientLight']> = {
  color: { type: 'scrgb', r: 50000, g: 50000, b: 50000 },
  illuminance: { n: 500000, d: 1000000 },
}
export const SDK_LIGHTS: Model3d['lights'] = [
  {
    type: 'point',
    color: { type: 'scrgb', r: 100000, g: 75000, b: 50000 },
    intensity: { n: 9765625, d: 1000000 },
    pos: [21959998, 70920001, 16344003],
    rad: 0,
  },
  {
    type: 'point',
    color: { type: 'scrgb', r: 40000, g: 60000, b: 95000 },
    intensity: { n: 12250000, d: 1000000 },
    pos: [-37964106, 51130435, 57631972],
    rad: 0,
  },
  {
    type: 'point',
    color: { type: 'scrgb', r: 86837, g: 72700, b: 100000 },
    intensity: { n: 3125000, d: 1000000 },
    pos: [-37739122, 58056624, -34769649],
    rad: 0,
  },
]

/** The am3d:model3d element (the a:graphicData child) for a model and its relationship ids. */
export function model3dXml(m: Model3d, glbRId: string, rasterRId: string): string {
  const t = m.transform
  const c = m.camera
  const trans =
    (t.meterPerModelUnit ? rat('meterPerModelUnit', t.meterPerModelUnit) : '') +
    (t.preTrans ? vec('preTrans', t.preTrans) : '') +
    (t.scale
      ? `<am3d:scale>${rat('sx', t.scale[0])}${rat('sy', t.scale[1])}${rat('sz', t.scale[2])}</am3d:scale>`
      : '') +
    (t.rot ? `<am3d:rot ax="${i(t.rot[0])}" ay="${i(t.rot[1])}" az="${i(t.rot[2])}"/>` : '') +
    (t.postTrans ? vec('postTrans', t.postTrans) : '')
  const projection =
    c.projection.type === 'perspective'
      ? `<am3d:perspective fov="${i(c.projection.fov)}"/>`
      : `<am3d:orthographic>${rat('sz', c.projection.size)}</am3d:orthographic>`
  const raster = m.raster
    ? `<am3d:raster rName="${escapeMarkup(m.raster.rName)}" rVer="${escapeMarkup(m.raster.rVer)}"><am3d:blip r:embed="${rasterRId}"/></am3d:raster>`
    : ''
  return (
    `<am3d:model3d r:embed="${glbRId}">` +
    `<am3d:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${i(m.frame.cx)}" cy="${i(m.frame.cy)}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${m.spPrExtra ?? ''}</am3d:spPr>` +
    `<am3d:camera>${pt('pos', c.pos)}${vec('up', c.up)}${pt('lookAt', c.lookAt)}${projection}</am3d:camera>` +
    `<am3d:trans>${trans}</am3d:trans>` +
    (m.attrSrcUrl ?? '') +
    raster +
    (m.extLst ? `<am3d:extLst>${m.extLst}</am3d:extLst>` : '') +
    (m.viewport.type === 'object'
      ? `<am3d:objViewport viewportSz="${i(m.viewport.size)}"/>`
      : '<am3d:winViewport/>') +
    (m.ambientLight
      ? `<am3d:ambientLight${en(m.ambientLight.enabled)}>${colorXml(m.ambientLight.color)}${rat('illuminance', m.ambientLight.illuminance)}</am3d:ambientLight>`
      : '') +
    m.lights.map(lightXml).join('') +
    '</am3d:model3d>'
  )
}

const xfrm = (f: Model3d['frame'], prefix: 'p' | 'a') =>
  `<${prefix}:xfrm${f.rot ? ` rot="${i(f.rot)}"` : ''}><a:off x="${i(f.x)}" y="${i(f.y)}"/>` +
  `<a:ext cx="${i(f.cx)}" cy="${i(f.cy)}"/></${prefix}:xfrm>`

/** The slide's spTree child: mc:AlternateContent with the 3D frame and its picture fallback. */
export function model3dSlideXml(
  m: Model3d,
  glbRId: string,
  pictureRId: string,
  rasterRId = pictureRId,
): string {
  const cNvPr =
    `<p:cNvPr id="${i(m.id)}" name="${escapeMarkup(m.name)}"` +
    (m.descr !== undefined ? ` descr="${escapeMarkup(m.descr)}"` : '') +
    '/>'
  return (
    `<mc:AlternateContent xmlns:mc="${MC_NS}">` +
    `<mc:Choice xmlns:am3d="${AM3D_NS}" Requires="am3d">` +
    `<p:graphicFrame><p:nvGraphicFramePr>${cNvPr}<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    xfrm(m.frame, 'p') +
    `<a:graphic><a:graphicData uri="${AM3D_NS}">${model3dXml(m, glbRId, rasterRId)}</a:graphicData></a:graphic>` +
    '</p:graphicFrame></mc:Choice>' +
    '<mc:Fallback><p:pic><p:nvPicPr>' +
    cNvPr +
    '<p:cNvPicPr><a:picLocks noGrp="1" noRot="1" noChangeAspect="1" noMove="1" noResize="1" ' +
    'noEditPoints="1" noAdjustHandles="1" noChangeArrowheads="1" noChangeShapeType="1" noCrop="1"/>' +
    '</p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
    `<p:blipFill><a:blip r:embed="${pictureRId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr>${xfrm(m.frame, 'a')}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    '</p:pic></mc:Fallback></mc:AlternateContent>'
  )
}

export interface Relationship {
  id: string
  type: string
  /** relative to the slide, as written in the .rels file */
  target: string
}

export interface WrittenModel3d {
  slideXmlFragment: string
  relationships: Relationship[]
  /** [Content_Types].xml Default entries the parts need */
  contentTypes: { extension: string; contentType: string }[]
  /** new parts: package path → bytes */
  parts: Record<string, Uint8Array>
}

const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
}

/** A relative relationship target from one part to another. */
function relativeTarget(from: string, to: string): string {
  const a = from.split('/').slice(0, -1)
  const b = to.split('/')
  let k = 0
  while (k < a.length && k < b.length - 1 && a[k] === b[k]) k++
  return [...a.slice(k).map(() => '..'), ...b.slice(k)].join('/')
}

/**
 * A 3D model as PowerPoint 365 stores it: the slide fragment, the slide relationships
 * to add (ids above those in `relsXml`), the content types and, when the bytes are
 * given, the GLB and picture parts at `glbPartPath` and `fallbackPicturePath`.
 */
export function writeModel3d(
  model: Model3d,
  pkg: { slidePath: string; relsXml?: string; glb?: Uint8Array; picture?: Uint8Array },
): WrittenModel3d {
  let next = 0
  for (const m of (pkg.relsXml ?? '').matchAll(/\bId="rId(\d+)"/g)) next = Math.max(next, +m[1]!)
  const rId = () => `rId${++next}`
  const glbRId = rId()
  const picRId = rId()
  const relationships: Relationship[] = [
    {
      id: glbRId,
      type: MODEL3D_REL_TYPE,
      target: relativeTarget(pkg.slidePath, model.glbPartPath),
    },
    {
      id: picRId,
      type: IMAGE_REL_TYPE,
      target: relativeTarget(pkg.slidePath, model.fallbackPicturePath),
    },
  ]
  let rasterRId = picRId
  if (model.rasterPicturePath && model.rasterPicturePath !== model.fallbackPicturePath) {
    rasterRId = rId()
    relationships.push({
      id: rasterRId,
      type: IMAGE_REL_TYPE,
      target: relativeTarget(pkg.slidePath, model.rasterPicturePath),
    })
  }
  const contentTypes = [{ extension: 'glb', contentType: GLB_CONTENT_TYPE }]
  for (const path of [model.fallbackPicturePath, model.rasterPicturePath]) {
    const ext = path?.split('.').pop()?.toLowerCase()
    const type = ext && PICTURE_TYPES[ext]
    if (type && !contentTypes.some((c) => c.extension === ext))
      contentTypes.push({ extension: ext, contentType: type })
  }
  const parts: Record<string, Uint8Array> = {}
  if (pkg.glb) parts[model.glbPartPath] = pkg.glb
  if (pkg.picture) parts[model.fallbackPicturePath] = pkg.picture
  return {
    slideXmlFragment: model3dSlideXml(model, glbRId, picRId, rasterRId),
    relationships,
    contentTypes,
    parts,
  }
}

/**
 * A 3D model block moved, resized or turned: both branches' frames (the Choice's p:xfrm,
 * the Fallback picture's a:xfrm) and the size in am3d:spPr, so PowerPoint 365 and older
 * versions put it in the same place. Everything else stays byte for byte.
 */
export function setModel3dFrame(xml: string, frame: Model3d['frame']): string {
  const body = (f: Model3d['frame']) =>
    `<a:off x="${i(f.x)}" y="${i(f.y)}"/><a:ext cx="${i(f.cx)}" cy="${i(f.cy)}"/>`
  const rot = (attrs: string) => {
    const rest = attrs.replace(/\s+rot="[^"]*"/, '')
    return frame.rot ? ` rot="${i(frame.rot)}"${rest}` : rest
  }
  const choice = element(xml, 'mc:Choice')
  const fallback = element(xml, 'mc:Fallback')
  const patch = (part: string, tag: string) =>
    part.replace(
      new RegExp(`<${tag}((?:\\s[^>]*)?)>[\\s\\S]*?</${tag}>`),
      (_m, attrs: string) => `<${tag}${rot(attrs)}>${body(frame)}</${tag}>`,
    )
  let out = xml
  if (fallback) {
    const pic = fallback.xml.replace(/<p:spPr\b[\s\S]*?<\/p:spPr>/, (spPr) => patch(spPr, 'a:xfrm'))
    out = out.slice(0, fallback.start) + pic + out.slice(fallback.start + fallback.xml.length)
  }
  if (choice) {
    let c = patch(choice.xml, 'p:xfrm')
    c = c.replace(
      /(<(?:[\w.-]+:)?spPr\b[^>]*>\s*<a:xfrm\b[^>]*>[\s\S]*?<a:ext\s+)cx="\d+"\s+cy="\d+"/,
      `$1cx="${i(frame.cx)}" cy="${i(frame.cy)}"`,
    )
    out = out.slice(0, choice.start) + c + out.slice(choice.start + choice.xml.length)
  }
  return out
}

/** The first free `<folder>/<stem>N.<ext>` among the package's part names. */
export function nextMediaPath(
  partNames: Iterable<string>,
  stem: string,
  ext: string,
  folder = 'ppt/media',
): string {
  const taken = new Set(partNames)
  for (let n = 1; ; n++) {
    const path = `${folder}/${stem}${n}.${ext}`
    if (!taken.has(path)) return path
  }
}

const enc = new TextEncoder()
const dec = new TextDecoder()

/**
 * Adds a written 3D model to an unzipped package (path → bytes) in place: the fragment
 * at the end of the slide's spTree, its relationships, content types and parts.
 */
export function addModel3dToPackage(
  files: Record<string, Uint8Array>,
  slidePath: string,
  model: Model3d,
  bytes: { glb: Uint8Array; picture: Uint8Array },
): WrittenModel3d {
  const relsPath = slidePath.replace(/([^/]+)$/, '_rels/$1.rels')
  const relsXml = files[relsPath]
    ? dec.decode(files[relsPath])
    : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  const written = writeModel3d(model, { slidePath, relsXml, ...bytes })
  const slideXml = dec.decode(files[slidePath]!)
  const at = slideXml.lastIndexOf('</p:spTree>')
  if (at < 0) throw new Error(`${slidePath} has no p:spTree`)
  files[slidePath] = enc.encode(
    slideXml.slice(0, at) + written.slideXmlFragment + slideXml.slice(at),
  )
  const rels = written.relationships
    .map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${escapeMarkup(r.target)}"/>`)
    .join('')
  files[relsPath] = enc.encode(relsXml.replace('</Relationships>', `${rels}</Relationships>`))
  let types = dec.decode(files['[Content_Types].xml']!)
  for (const c of written.contentTypes) {
    if (new RegExp(`<Default\\s+Extension="${c.extension}"`, 'i').test(types)) continue
    types = types.replace(
      /(<Types\b[^>]*>)/,
      `$1<Default Extension="${c.extension}" ContentType="${c.contentType}"/>`,
    )
  }
  files['[Content_Types].xml'] = enc.encode(types)
  Object.assign(files, written.parts)
  return written
}
