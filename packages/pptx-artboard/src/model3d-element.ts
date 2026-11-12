// SPDX-License-Identifier: Apache-2.0
/**
 * The 3D model element of Slides and PowerPoint 365's am3d:model3d (docs/spec/scene3d-embed.md,
 * Files; docs/spec/pptx-3d.md): an imported block as the element, the element as a block.
 * The parts Slides does not edit come back from the element's `pptx` record.
 */
import {
  glbBounds,
  glbBytes,
  MODEL3D_MIME,
  orbitEye,
  orbitOf,
  posterKey,
  uid,
  type Model3dElement,
} from '@gladoffice/artboard/model'
import {
  appendRawElements,
  nextCNvPrId,
  type OpenedPptx,
  type PackageArchive,
} from '@gladoffice/pptx-engine'
import { toBase64 } from '@gladoffice/platform/base64'
import {
  nextMediaPath,
  writeModel3d,
  type Model3d,
  type Model3dCamera as Am3dCamera,
  type Vec3,
} from './model3d'
import { am3dCameraToThree, am3dModelMatrix, threeCameraToAm3d } from './model3d-camera'
import type { LoadImage } from './export'
import { emu } from './units'

/** what an imported element keeps of its block: everything Slides does not edit */
interface PptxRecord {
  camera: Am3dCamera
  /** the orbit the camera was read as: while the element's is the same, `camera` is written */
  orbit: Model3dElement['camera']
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

/** an am3d camera as an orbit camera (+Y up); an orthographic one as 45° showing the same height */
function orbitOfAm3d(camera: Am3dCamera, frame: { cx: number; cy: number }) {
  const three = am3dCameraToThree(camera, frame)
  if (three.type === 'perspective') return orbitOf(three.position, three.target, three.fov ?? 45)
  const d = three.position.map((v, k) => v - three.target[k]!) as Vec3
  const length = Math.hypot(...d) || 1
  const distance = (three.height ?? 1) / 2 / Math.tan((22.5 * Math.PI) / 180)
  const eye = three.target.map((v, k) => v + (d[k]! / length) * distance) as Vec3
  return orbitOf(eye, three.target, 45)
}

/** An imported 3D model block as a 3D model element in `box` (px); its poster the file's picture. */
export function model3dElementOf(
  model: Model3d,
  glb: Uint8Array,
  box: { x: number; y: number; width: number; height: number },
  poster: string | undefined,
): Model3dElement {
  const camera = orbitOfAm3d(model.camera, model.frame)
  const matrix = am3dModelMatrix(model.transform)
  const record: PptxRecord = {
    camera: model.camera,
    orbit: camera,
    transform: model.transform,
    viewport: model.viewport,
    lights: model.lights,
    ...(model.ambientLight ? { ambientLight: model.ambientLight } : {}),
    ...(model.raster ? { raster: model.raster } : {}),
    ...(model.descr !== undefined ? { descr: model.descr } : {}),
    ...(model.spPrExtra ? { spPrExtra: model.spPrExtra } : {}),
    ...(model.attrSrcUrl ? { attrSrcUrl: model.attrSrcUrl } : {}),
    ...(model.extLst ? { extLst: model.extLst } : {}),
  }
  const el: Model3dElement = {
    id: uid(),
    type: 'model3d',
    src: `data:${MODEL3D_MIME};base64,${toBase64(glb)}`,
    camera,
    bounds: glbBounds(glb, matrix),
    matrix,
    ...box,
    rotation: 0,
    opacity: 1,
    ...(model.name ? { name: model.name } : {}),
    pptx: record as unknown as Record<string, unknown>,
  }
  if (poster) {
    el.poster = poster
    el.posterOf = posterKey(el)
  }
  return el
}

/**
 * The lighting of a new 3D model: the ambient light and the three point lights of
 * Microsoft's Open XML SDK sample (unverified as PowerPoint's own default).
 */
const SDK_AMBIENT: NonNullable<Model3d['ambientLight']> = {
  color: { type: 'scrgb', r: 50000, g: 50000, b: 50000 },
  illuminance: { n: 500000, d: 1000000 },
}
const SDK_LIGHTS: Model3d['lights'] = [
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

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** the am3d block of an element in a frame (EMU), its GLB and poster parts named in `names` */
export function model3dOf(
  el: Model3dElement,
  frame: Model3d['frame'],
  id: number,
  names: Iterable<string>,
): Model3d {
  const record = (el.pptx ?? {}) as Partial<PptxRecord>
  const taken = new Set(names)
  const glbPartPath = nextMediaPath(taken, 'model3d', 'glb')
  const fallbackPicturePath = nextMediaPath(taken, 'image', 'png')
  const camera =
    record.camera && same(record.orbit, el.camera)
      ? record.camera
      : threeCameraToAm3d({
          type: 'perspective',
          position: orbitEye(el.camera),
          up: [0, 1, 0],
          target: [...el.camera.target],
          fov: el.camera.fov,
          aspect: frame.cy ? frame.cx / frame.cy : 1,
        })
  return {
    id,
    name: el.name ?? `3D Model ${id}`,
    ...(record.descr !== undefined ? { descr: record.descr } : {}),
    frame,
    glbPartPath,
    fallbackPicturePath,
    raster: record.raster ?? { rName: 'GladOffice', rVer: '1.0' },
    camera,
    transform: record.transform ?? {},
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

const enc = new TextEncoder()
const relsPathOf = (slidePath: string) => slidePath.replace(/([^/]+)$/, '_rels/$1.rels')
const EMPTY_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
const escAttr = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/**
 * Writes a 3D model's parts, relationships and content types into the package and returns
 * the slide fragment (the mc:AlternateContent block) to append to the slide.
 */
export function writeModel3dParts(
  archive: PackageArchive,
  slidePath: string,
  model: Model3d,
  bytes: { glb: Uint8Array; picture: Uint8Array },
): string {
  const relsPath = relsPathOf(slidePath)
  const relsXml = archive.readText(relsPath) ?? EMPTY_RELS
  const written = writeModel3d(model, { slidePath, relsXml, ...bytes })
  for (const [path, data] of Object.entries(written.parts)) archive.entries.set(path, data)
  const rels = written.relationships
    .map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${escAttr(r.target)}"/>`)
    .join('')
  archive.entries.set(
    relsPath,
    enc.encode(
      /<\/Relationships>/.test(relsXml)
        ? relsXml.replace('</Relationships>', `${rels}</Relationships>`)
        : relsXml.replace(/<Relationships\b([^>]*)\/>/, `<Relationships$1>${rels}</Relationships>`),
    ),
  )
  let types = archive.readText('[Content_Types].xml') ?? ''
  for (const c of written.contentTypes) {
    if (new RegExp(`<Default\\s+Extension="${c.extension}"`, 'i').test(types)) continue
    types = types.replace(
      /(<Types\b[^>]*>)/,
      `$1<Default Extension="${c.extension}" ContentType="${c.contentType}"/>`,
    )
  }
  archive.entries.set('[Content_Types].xml', enc.encode(types))
  return written.slideXmlFragment
}

/** a transparent 1 × 1 PNG: the fallback picture of a model whose poster is not drawn yet */
const BLANK_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)

/**
 * Writes a 3D model element onto slide `index` (appended): false when its GLB cannot be
 * read; `poster: false` when it had no poster to write (a blank picture stands in).
 */
export async function writeModel3dElement(
  opened: OpenedPptx,
  index: number,
  el: Model3dElement,
  load: LoadImage,
): Promise<{ written: boolean; poster: boolean }> {
  const slide = opened.deck.slides[index]!
  const glb = glbBytes(el.src)
  if (!glb) return { written: false, poster: false }
  const loaded = el.poster ? await load(el.poster).catch(() => null) : null
  const png = loaded?.ext === 'png' ? loaded.bytes : null
  const frame = {
    x: emu(el.x),
    y: emu(el.y),
    cx: emu(el.width),
    cy: emu(el.height),
    ...(el.rotation ? { rot: Math.round(el.rotation * 60000) } : {}),
  }
  const model = model3dOf(el, frame, nextCNvPrId(slide), opened.archive.entries.keys())
  const fragment = writeModel3dParts(opened.archive, slide.path, model, {
    glb,
    picture: png ?? BLANK_PNG,
  })
  appendRawElements(opened, index, [fragment])
  return { written: true, poster: !!png }
}
