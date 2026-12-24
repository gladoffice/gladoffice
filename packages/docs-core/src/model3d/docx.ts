// SPDX-License-Identifier: Apache-2.0
/**
 * 3D pictures in a .docx (docs/spec/docs-model3d.md, Storage in DOCX): Word 365's own
 * am3d:model3d inside mc:AlternateContent, with the poster as the Fallback picture. Two
 * passes around the engine, so `docx-engine` stays as it is; loaded only for a document
 * with a 3D model.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { scanBody, type Block } from '@gladoffice/docx-engine'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { DEFAULT_ZIP_LIMITS } from '@gladoffice/zip-gate'
import {
  AM3D_NS,
  am3dModelMatrix,
  GLB_CONTENT_TYPE,
  MODEL3D_REL_TYPE,
  model3dXml,
  nextMediaPath,
  orbitOfAm3d,
  readModel3d,
  readRelationships,
  SDK_AMBIENT,
  SDK_LIGHTS,
  threeCameraToAm3d,
  type Model3d,
} from '@gladoffice/scene3d-core/am3d'
import { glbBounds, MODEL3D_MIME, orbitEye, posterKeyOf } from '@gladoffice/scene3d-core/embed'
import type { DocModel3d } from './picture'

const DOC = 'word/document.xml'
const RELS = 'word/_rels/document.xml.rels'
const MC_NS = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const PICTURE_URI = 'http://schemas.openxmlformats.org/drawingml/2006/picture'

/** what a 3D picture keeps of its block: everything Docs does not edit */
interface Am3dRecord {
  camera: Model3d['camera']
  /** the orbit the camera was read as: while the picture's is the same, `camera` is written */
  orbit: DocModel3d['camera']
  transform: Model3d['transform']
  viewport: Model3d['viewport']
  ambientLight?: Model3d['ambientLight']
  lights: Model3d['lights']
  raster?: Model3d['raster']
  descr?: string
  spPrExtra?: string
  attrSrcUrl?: string
  extLst?: string
}

/** a 3D model found on open: the model and whether its picture was drawn for its camera */
export interface FoundModel3d {
  model: DocModel3d
  /** the block carried am3d:raster: the picture shows the camera */
  fresh: boolean
}

/** The element `<tag …>…</tag>` from `from`, matching nested elements of the same name. */
function elementAt(xml: string, tag: string, from = 0): { start: number; end: number } | null {
  const open = new RegExp(`<${tag}(?=[\\s/>])|</${tag}>`, 'g')
  open.lastIndex = from
  let depth = 0
  let start = -1
  for (let m = open.exec(xml); m; m = open.exec(xml)) {
    if (m[0].startsWith('</')) {
      depth--
      if (depth === 0) return { start, end: m.index + m[0].length }
      continue
    }
    const tagEnd = xml.indexOf('>', m.index)
    const selfClosing = xml[tagEnd - 1] === '/'
    if (depth === 0) start = m.index
    if (selfClosing) {
      if (depth === 0) return { start, end: tagEnd + 1 }
    } else depth++
  }
  return null
}

/** a `<Relationship>` element of a relationships part, self-closing or not, with any prefix */
const RELATIONSHIP =
  /<(?:[\w.-]+:)?Relationship\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:[\w.-]+:)?Relationship>)/g
/** a relationship's Id attribute, in double or single quotes */
const ID_ATTR = /\bId\s*=\s*(?:"([^"]*)"|'([^']*)')/
const idOf = (relationship: string) => {
  const m = ID_ATTR.exec(relationship)
  return m ? (m[1] ?? m[2]) : undefined
}

/** the `<Relationship>` elements of a relationships part (self-closing or not), by id */
function relationshipsById(relsXml: string): Map<string, string> {
  const byId = new Map<string, string>()
  for (const m of relsXml.matchAll(RELATIONSHIP)) {
    const id = idOf(m[0])
    if (id !== undefined && !byId.has(id)) byId.set(id, m[0])
  }
  return byId
}
/** how many times `xml` names each relationship id (r:embed, r:link, r:id) */
function nameCounts(xml: string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const m of xml.matchAll(/\br:(?:embed|link|id)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const id = (m[1] ?? m[2])!
    counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}
/**
 * A relationship id `ids` does not hold, added to it: rId and one more than the highest number
 * any id ends in (`rId7`, `image12`, in either quotes), then the next free one.
 */
function freshRId(ids: Set<string>): string {
  let n = 0
  for (const id of ids) {
    const m = /(?:^|\D)(\d{1,15})$/.exec(id)
    if (m) n = Math.max(n, Number(m[1]))
  }
  let id = `rId${++n}`
  while (ids.has(id)) id = `rId${++n}`
  ids.add(id)
  return id
}
/** `relsXml` with relationships added before its closing tag, given the part's own prefix */
const withRelationships = (relsXml: string, add: (prefix: string) => string) =>
  relsXml.replace(
    /<\/((?:[\w.-]+:)?)Relationships>(\s*)$/,
    (_, prefix: string, tail: string) => `${add(prefix)}</${prefix}Relationships>${tail}`,
  )

/**
 * Every part a relationship still names: the body's (`relsXml`, as edited) or any other
 * part's (a header's model may share the body's GLB). Each relationships part is read once.
 */
function namedParts(files: Record<string, Uint8Array>, relsXml: string): Set<string> {
  const named = new Set<string>()
  for (const [path, data] of Object.entries(files)) {
    if (!path.endsWith('.rels')) continue
    const xml = path === RELS ? relsXml : strFromU8(data)
    // word/_rels/header1.xml.rels holds the relationships of word/header1.xml, and
    // _rels/.rels those of the package, whose targets resolve from its root
    const source = path === '_rels/.rels' ? '' : path.replace(/(^|\/)_rels\/([^/]+)\.rels$/, '$1$2')
    for (const part of readRelationships(xml, source).values()) named.add(part)
  }
  return named
}

const isAm3d = (xml: string) => xml.includes(AM3D_NS) && /<(?:[\w.-]+:)?model3d\b/.test(xml)
const embedOf = (xml: string) => /<a:blip\b[^>]*\br:embed="([^"]*)"/.exec(xml)?.[1]

/**
 * Open: each body paragraph whose only content is one am3d mc:AlternateContent becomes its
 * Fallback picture, and its GLB relationship and part are taken out; the models come back
 * keyed by the Fallback picture's relationship id. Null when the package holds none.
 */
export function openModel3dDocx(
  bytes: Uint8Array,
): { bytes: Uint8Array; found: Map<string, FoundModel3d> } | null {
  // the engine's own zip limits, before a part is unpacked: this pass runs on the page,
  // ahead of the engine's gate (docs/spec/quality.md, Malformed files)
  const files = unzipCapped(bytes, {
    entry: DEFAULT_ZIP_LIMITS.maxPartBytes,
    total: DEFAULT_ZIP_LIMITS.maxTotalBytes,
    count: DEFAULT_ZIP_LIMITS.maxParts,
  })
  if (!files[DOC] || !files[RELS]) return null
  const xml = strFromU8(files[DOC])
  if (!xml.includes(AM3D_NS)) return null
  let relsXml = strFromU8(files[RELS])
  const targets = readRelationships(relsXml, DOC)
  const found = new Map<string, FoundModel3d>()
  const dropped = new Set<string>()
  let names: Map<string, number> | undefined
  let rels: Map<string, string> | undefined
  /** every id the part holds, in any quoting or form, and the ones given out */
  let ids: Set<string> | undefined
  let out = ''
  let at = 0
  for (const el of scanBody(xml).elements) {
    if (el.name !== 'w:p') continue
    const p = xml.slice(el.start, el.end)
    if (!isAm3d(p)) continue
    const alt = elementAt(p, 'mc:AlternateContent')
    if (!alt) continue
    const altXml = p.slice(alt.start, alt.end)
    const rest = p.slice(0, alt.start) + p.slice(alt.end)
    // the picture alone in its paragraph: no text, no other drawing
    if (!isAm3d(altXml) || /<w:(?:t|drawing|pict|object)\b|<mc:AlternateContent\b/.test(rest))
      continue
    const fallback = elementAt(altXml, 'mc:Fallback')
    const read = readModel3d(altXml, { slidePath: DOC, relsXml, targets })
    const picture = fallback ? altXml.slice(fallback.start, fallback.end) : ''
    const shared = embedOf(picture)
    const glb = read && files[read.glbPartPath]
    if (!read || !shared || !glb || !/<w:drawing\b/.test(picture)) continue
    let inner = picture.slice(picture.indexOf('>') + 1, picture.lastIndexOf('</'))
    // the models are keyed by their picture's relationship: a picture whose relationship
    // another model or any other drawing of the document also names gets one of its own to
    // the same part, so only this picture carries the model
    let rId = shared
    // the document's names and the part's relationships are read once, at the first model
    names ??= nameCounts(xml)
    const inAlt = nameCounts(altXml).get(shared) ?? 0
    if (found.has(shared) || (names.get(shared) ?? 0) > inAlt) {
      rels ??= relationshipsById(relsXml)
      const rel = rels.get(shared)
      if (!rel) continue
      ids ??= new Set(rels.keys())
      rId = freshRId(ids)
      const copy = rel.replace(ID_ATTR, `Id="${rId}"`)
      relsXml = withRelationships(relsXml, () => copy)
      targets.set(rId, targets.get(shared)!)
      inner = inner.replace(`r:embed="${shared}"`, `r:embed="${rId}"`)
    }
    out += xml.slice(at, el.start + alt.start) + inner
    at = el.start + alt.end
    const matrix = Object.keys(read.transform).length ? am3dModelMatrix(read.transform) : undefined
    const camera = orbitOfAm3d(read.camera, read.frame)
    const record: Am3dRecord = {
      camera: read.camera,
      orbit: camera,
      transform: read.transform,
      viewport: read.viewport,
      lights: read.lights,
      ...(read.ambientLight ? { ambientLight: read.ambientLight } : {}),
      ...(read.raster ? { raster: read.raster } : {}),
      ...(read.descr !== undefined ? { descr: read.descr } : {}),
      ...(read.spPrExtra ? { spPrExtra: read.spPrExtra } : {}),
      ...(read.attrSrcUrl ? { attrSrcUrl: read.attrSrcUrl } : {}),
      ...(read.extLst ? { extLst: read.extLst } : {}),
    }
    found.set(rId, {
      fresh: !!read.raster,
      model: {
        src: `data:${MODEL3D_MIME};base64,${toBase64(glb)}`,
        camera,
        bounds: glbBounds(glb, matrix),
        ...(matrix ? { matrix } : {}),
        ...(targets.get(rId) ? { posterPart: targets.get(rId)!, posterRId: rId } : {}),
        am3d: record as unknown as Record<string, unknown>,
      },
    })
    // the save writes the GLB's relationship and the raster's picture again
    const kept = nameCounts([record.spPrExtra, record.attrSrcUrl, record.extLst].join())
    for (const id of nameCounts(altXml).keys()) if (!kept.has(id)) dropped.add(id)
  }
  if (!found.size) return null
  out += xml.slice(at)
  // the document and every relationships part are read once, whatever the number of models
  const stillNamed = nameCounts(out)
  const removed = new Set<string>()
  const orphans = new Set<string>()
  for (const id of dropped) {
    // still named by a block kept as it came (a model inside a line of text)
    if (stillNamed.has(id)) continue
    removed.add(id)
    const part = targets.get(id)
    if (part) orphans.add(part)
  }
  if (removed.size) {
    // self-closing or closed with its own tag, as relationshipsById reads them; the first
    // of an id only, as it is the one read
    const seen = new Set<string>()
    relsXml = relsXml.replace(RELATIONSHIP, (rel) => {
      const id = idOf(rel)
      if (id === undefined || seen.has(id)) return rel
      seen.add(id)
      return removed.has(id) ? '' : rel
    })
    const named = namedParts(files, relsXml)
    for (const part of orphans) if (!named.has(part)) delete files[part]
  }
  files[DOC] = strToU8(out)
  files[RELS] = strToU8(relsXml)
  return { bytes: zipSync(files), found }
}

interface JsonNode {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
}

/** Open, after the engine: the 3D models put on the pictures that show them. */
export function attachModel3d<T extends JsonNode>(
  json: T,
  blocks: readonly Pick<Block, 'docxIndex' | 'originalXml'>[],
  found: Map<string, FoundModel3d>,
): T {
  const byIndex = new Map(blocks.map((b) => [b.docxIndex, b]))
  for (const node of json.content ?? []) {
    const attrs = node.attrs
    if (node.type !== 'docProtected' || attrs?.blockType !== 'image') continue
    const block = byIndex.get(attrs.docxIndex as number)
    const rId = block?.originalXml ? embedOf(block.originalXml) : undefined
    const hit = rId ? found.get(rId) : undefined
    if (!hit) continue
    const w = Number(attrs.imageWidthPx) || 0
    const h = Number(attrs.imageHeightPx) || 0
    node.attrs = {
      ...attrs,
      model3d: {
        ...hit.model,
        ...(hit.fresh
          ? { posterOf: posterKeyOf(hit.model.camera, w > 0 && h > 0 ? w / h : 1) }
          : {}),
      },
    }
  }
  return json
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const equalBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, i) => v === b[i])
const dataBytes = (url: unknown) => {
  const m = typeof url === 'string' ? /^data:[^;,]*;base64,(.*)$/s.exec(url) : null
  return m ? fromBase64(m[1]!) : null
}

/** the am3d block of a 3D picture in a frame (EMU) */
function blockOf(
  model: DocModel3d,
  stale: boolean,
  frame: { cx: number; cy: number },
  docPr: { id: number; name: string },
  parts: { glb: string; picture: string },
): Model3d {
  const record = (model.am3d ?? {}) as Partial<Am3dRecord>
  const camera =
    record.camera && same(record.orbit, model.camera)
      ? record.camera
      : threeCameraToAm3d({
          type: 'perspective',
          position: orbitEye(model.camera),
          up: [0, 1, 0],
          target: [...model.camera.target],
          fov: model.camera.fov,
          aspect: frame.cy ? frame.cx / frame.cy : 1,
        })
  return {
    id: docPr.id,
    name: docPr.name,
    ...(record.descr !== undefined ? { descr: record.descr } : {}),
    frame: { x: 0, y: 0, ...frame },
    glbPartPath: parts.glb,
    fallbackPicturePath: parts.picture,
    // no raster: the picture was not drawn for this camera, and GladOffice draws it on open
    ...(stale ? {} : { raster: record.raster ?? { rName: 'GladOffice', rVer: '1.0' } }),
    camera,
    transform: (model.matrix && record.transform) || {},
    viewport: record.viewport ?? { type: 'window' },
    ...(record.ambientLight !== undefined || !record.lights
      ? { ambientLight: record.ambientLight ?? SDK_AMBIENT }
      : {}),
    lights: record.lights ?? SDK_LIGHTS,
    ...(record.spPrExtra ? { spPrExtra: record.spPrExtra } : {}),
    ...(record.attrSrcUrl ? { attrSrcUrl: record.attrSrcUrl } : {}),
    ...(record.extLst ? { extLst: record.extLst } : {}),
  }
}

/** the 3D pictures of a document's JSON, each with its poster's bytes where they are known */
function picturesOf(json: JsonNode) {
  const out: { model: DocModel3d; attrs: Record<string, unknown>; poster: Uint8Array | null }[] = []
  for (const node of json.content ?? []) {
    const attrs = node.attrs
    const model = attrs?.blockType === 'image' ? (attrs.model3d as DocModel3d | null) : null
    if (node.type !== 'docProtected' || !model) continue
    const replaced = attrs!.imageReplace as { base64?: string } | null
    const generated = attrs!.genImage as { base64?: string } | null
    const poster = replaced?.base64
      ? fromBase64(replaced.base64)
      : generated?.base64
        ? fromBase64(generated.base64)
        : dataBytes(attrs!.imageDataUrl)
    out.push({ model, attrs: attrs!, poster })
  }
  return out
}

/**
 * Save, after the engine: each 3D picture's drawing (an opened one's by its relationship id,
 * another's by its poster's bytes) is wrapped in Word's mc:AlternateContent with its am3d
 * Choice, its GLB part and relationship added.
 */
export function saveModel3dDocx(bytes: Uint8Array, json: JsonNode): Uint8Array {
  const pictures = picturesOf(json)
  if (!pictures.length) return bytes
  const files = unzipSync(bytes)
  if (!files[DOC]) return bytes
  for (const p of pictures)
    if (!p.poster && p.model.posterPart && files[p.model.posterPart])
      p.poster = files[p.model.posterPart]!
  let relsXml = files[RELS] ? strFromU8(files[RELS]) : ''
  const targets = readRelationships(relsXml, DOC)
  const xml = strFromU8(files[DOC])
  const ids = new Set(relationshipsById(relsXml).keys())
  const newRels: ((prefix: string) => string)[] = []
  const used = new Set<number>()
  // an opened picture goes back on the drawing of its own relationship while the document
  // still names it; the others (new, or with a new poster) are found by their poster's bytes
  const named = nameCounts(xml)
  const byRId = (p: (typeof pictures)[number]) =>
    !!p.model.posterRId && named.has(p.model.posterRId)
  const claimed = new Set(pictures.filter(byRId).map((p) => p.model.posterRId!))
  let out = ''
  let at = 0
  for (let from = 0; ;) {
    const drawing = elementAt(xml, 'w:drawing', from)
    if (!drawing) break
    from = drawing.end
    const d = xml.slice(drawing.start, drawing.end)
    const rId = d.includes(PICTURE_URI) ? embedOf(d) : undefined
    const part = rId ? targets.get(rId) : undefined
    const bytesOf = part ? files[part] : undefined
    // inside an mc:AlternateContent already (a block kept as it came)
    const before = xml.lastIndexOf('<mc:AlternateContent', drawing.start)
    if (before >= 0 && xml.indexOf('</mc:AlternateContent>', before) > drawing.start) continue
    const k = !rId
      ? -1
      : claimed.has(rId)
        ? pictures.findIndex((p, i) => !used.has(i) && byRId(p) && p.model.posterRId === rId)
        : bytesOf
          ? pictures.findIndex(
              (p, i) => !used.has(i) && !byRId(p) && p.poster && equalBytes(p.poster, bytesOf),
            )
          : -1
    if (k < 0 || !part) continue
    used.add(k)
    const { model, attrs } = pictures[k]!
    const glbBytes = dataBytes(model.src)
    if (!glbBytes) continue
    const glbPath = nextMediaPath(Object.keys(files), 'model3d', 'glb', 'word/media')
    files[glbPath] = glbBytes
    const glbRId = freshRId(ids)
    newRels.push(
      (prefix) =>
        `<${prefix}Relationship Id="${glbRId}" Type="${MODEL3D_REL_TYPE}" Target="${glbPath.slice('word/'.length)}"/>`,
    )
    const extent = /<wp:extent\s+cx="(\d+)"\s+cy="(\d+)"/.exec(d)
    const docPr = /<wp:docPr\b[^>]*\bid="(\d+)"[^>]*?\bname="([^"]*)"/.exec(d)
    const w = Number(attrs.imageWidthPx) || 1
    const h = Number(attrs.imageHeightPx) || 1
    const stale = model.posterOf !== posterKeyOf(model.camera, w / h)
    const block = blockOf(
      model,
      stale,
      { cx: Number(extent?.[1] ?? 0), cy: Number(extent?.[2] ?? 0) },
      {
        id: Number(docPr?.[1] ?? 1),
        name: (docPr?.[2] ?? '').replaceAll('&amp;', '&') || '3D Model',
      },
      { glb: glbPath, picture: part },
    )
    const choice = d.replace(
      /<a:graphicData\b[^>]*>[\s\S]*<\/a:graphicData>/,
      () => `<a:graphicData uri="${AM3D_NS}">${model3dXml(block, glbRId, rId!)}</a:graphicData>`,
    )
    out +=
      xml.slice(at, drawing.start) +
      `<mc:AlternateContent xmlns:mc="${MC_NS}">` +
      `<mc:Choice xmlns:am3d="${AM3D_NS}" Requires="am3d">${choice}</mc:Choice>` +
      `<mc:Fallback>${d}</mc:Fallback></mc:AlternateContent>`
    at = drawing.end
  }
  if (!newRels.length) return bytes
  out += xml.slice(at)
  files[DOC] = strToU8(out)
  relsXml = withRelationships(relsXml, (prefix) => newRels.map((rel) => rel(prefix)).join(''))
  files[RELS] = strToU8(relsXml)
  let types = strFromU8(files['[Content_Types].xml']!)
  if (!/<Default\s+Extension="glb"/i.test(types))
    types = types.replace(
      /(<Types\b[^>]*>)/,
      `$1<Default Extension="glb" ContentType="${GLB_CONTENT_TYPE}"/>`,
    )
  files['[Content_Types].xml'] = strToU8(types)
  return zipSync(files)
}
