// SPDX-License-Identifier: Apache-2.0
// The 3D model element in PowerPoint files (docs/spec/scene3d-embed.md, Files).
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createModel3d,
  glbBounds,
  posterKey,
  type Model3dElement,
} from '@gladoffice/artboard/model'
import { toBase64 } from '@gladoffice/platform/base64'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import {
  addModel3dToPackage,
  GLB_CONTENT_TYPE,
  MODEL3D_REL_TYPE,
  nextMediaPath,
  readModel3d,
  type Model3d,
} from '../src/model3d'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
const POSTER = `data:image/png;base64,${toBase64(PNG)}`
const PNG2 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)
const POSTER2 = `data:image/png;base64,${toBase64(PNG2)}`
const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((v, k) => v === b[k])

/** a GLB whose JSON names one 2 m cube at x = 3 (no binary chunk: only its bounds are read) */
function glb(x = 3): Uint8Array {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ translation: [x, 0, 0], mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ min: [-1, -1, -1], max: [1, 1, 1], count: 8, type: 'VEC3', componentType: 5126 }],
  })
  while (text.length % 4) text += ' '
  const body = new TextEncoder().encode(text)
  const out = new Uint8Array(20 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, body.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(body, 20)
  return out
}
const GLB = glb()
const SRC = `data:model/gltf-binary;base64,${toBase64(GLB)}`
const SLIDE = 'ppt/slides/slide1.xml'

const relsOf = (files: Record<string, Uint8Array>) =>
  strFromU8(files['ppt/slides/_rels/slide1.xml.rels']!)
const blockOf = (xml: string) =>
  /<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/.exec(xml)?.[0] ?? ''
const readBlock = (files: Record<string, Uint8Array>) =>
  readModel3d(blockOf(strFromU8(files[SLIDE]!)), { slidePath: SLIDE, relsXml: relsOf(files) })!

function element(): Model3dElement {
  const el = createModel3d({
    src: SRC,
    bounds: glbBounds(GLB),
    x: 160,
    y: 90,
    width: 640,
    height: 480,
    name: 'Cube',
    poster: POSTER,
  })
  el.camera = { ...el.camera, azimuth: 30, elevation: 20 }
  el.posterOf = posterKey(el)
  return el
}

async function exported(el = element()) {
  const doc = createDocument({ width: 1920, height: 1080, name: '3D' })
  doc.kind = 'deck'
  doc.pages[0]!.elements.push(el)
  const out = await exportPptx(doc)
  return { out, files: unzipSync(out.bytes), el }
}

/** a deck PowerPoint-style: a model with a 30 cm unit, an orthographic camera and extras */
async function powerPointDeck() {
  const doc = createDocument({ width: 1920, height: 1080, name: '3D' })
  const files = unzipSync((await exportPptx(doc)).bytes)
  const model: Model3d = {
    id: 9,
    name: '3D Model 1',
    descr: 'A cube',
    frame: { x: 914400, y: 457200, cx: 4572000, cy: 3429000 },
    glbPartPath: nextMediaPath(Object.keys(files), 'model3d', 'glb'),
    fallbackPicturePath: nextMediaPath(Object.keys(files), 'image', 'png'),
    raster: { rName: 'Office3DRenderer', rVer: '16.0.8326' },
    camera: {
      pos: [0, 0, 180000000],
      up: [0, 36000000, 0],
      lookAt: [0, 0, 0],
      projection: { type: 'perspective', fov: 2700000 },
    },
    transform: { meterPerModelUnit: { n: 300000, d: 1000000 }, preTrans: [-3600000, 0, 0] },
    viewport: { type: 'object', size: 5418666 },
    ambientLight: {
      color: { type: 'scrgb', r: 50000, g: 50000, b: 50000 },
      illuminance: { n: 1, d: 2 },
    },
    lights: [{ type: 'unknown' }],
    extLst:
      '<a:ext uri="{E9DE012E-A134-456F-84FE-255F9AAD75C6}"><a3danim:posterFrame xmlns:a3danim="http://schemas.microsoft.com/office/drawing/2018/animation/model3d" animId="0"/></a:ext>',
  }
  addModel3dToPackage(files, SLIDE, model, { glb: GLB, picture: PNG })
  return { bytes: zipSync(files), model }
}

describe('3D model elements in PowerPoint', () => {
  it('a 3D model element exports as am3d:model3d with its poster as the fallback picture', async () => {
    const { out, files, el } = await exported()
    expect(out.notice).toEqual([])
    const m = readBlock(files)
    expect(m.name).toBe('Cube')
    expect(m.frame).toEqual({ x: 160 * 6350, y: 90 * 6350, cx: 640 * 6350, cy: 480 * 6350 })
    expect(files[m.glbPartPath]).toEqual(GLB)
    expect(files[m.fallbackPicturePath]).toEqual(PNG)
    expect(m.viewport).toEqual({ type: 'window' })
    expect(m.raster).toEqual({ rName: 'GladOffice', rVer: '1.0' })
    expect(m.lights).toHaveLength(3)
    expect(m.camera.projection).toEqual({ type: 'perspective', fov: el.camera.fov * 60000 })
    expect(m.camera.up).toEqual([0, 36000000, 0])
    expect(strFromU8(files['[Content_Types].xml']!)).toContain(
      `<Default Extension="glb" ContentType="${GLB_CONTENT_TYPE}"/>`,
    )
    expect(relsOf(files)).toContain(`Type="${MODEL3D_REL_TYPE}"`)
  })

  it('a pptx 3D model imports as a 3D model element with its GLB, camera and poster', async () => {
    const { bytes } = await powerPointDeck()
    const { doc } = await importPptx(bytes)
    const el = doc.pages[0]!.elements.find((e) => e.type === 'model3d') as Model3dElement
    expect(el).toMatchObject({ x: 144, y: 72, width: 720, height: 540, name: '3D Model 1' })
    expect(el.src).toBe(SRC)
    expect(el.poster).toBe(POSTER)
    // the file's picture stands until the camera or the aspect changes
    expect(el.posterOf).toBe(posterKey(el))
    // the camera at +z 5 m, looking at the origin: the front, 45°
    expect(el.camera.azimuth).toBeCloseTo(0, 6)
    expect(el.camera.elevation).toBeCloseTo(0, 6)
    expect(el.camera.distance).toBeCloseTo(5, 6)
    expect(el.camera.fov).toBeCloseTo(45, 6)
    // the cube at x = 3 model units of 30 cm, moved 10 cm back: its centre at x = 0.8 m
    expect(el.bounds.center[0]).toBeCloseTo(0.8, 6)
    expect(el.matrix).toHaveLength(16)
  })

  it('an exported 3D model imports back with the same camera', async () => {
    const { out, el } = await exported()
    const { doc } = await importPptx(out.bytes)
    const back = doc.pages[0]!.elements.find((e) => e.type === 'model3d') as Model3dElement
    for (const key of ['azimuth', 'elevation', 'distance', 'fov'] as const)
      expect(back.camera[key]).toBeCloseTo(el.camera[key], 4)
    back.camera.target.forEach((v, k) => expect(v).toBeCloseTo(el.camera.target[k]!, 4))
    expect(back.src).toBe(el.src)
    expect(back.poster).toBe(POSTER)
    expect(back).toMatchObject({ x: 160, y: 90, width: 640, height: 480 })
  })

  it('an imported 3D model with a turned camera saves its block again with the new camera', async () => {
    const { bytes, model } = await powerPointDeck()
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const el = doc.pages[0]!.elements.find((e) => e.type === 'model3d') as Model3dElement
    el.camera = { ...el.camera, azimuth: 90 }
    const files = unzipSync((await savePptxOnto(doc, base)).bytes)
    const blocks = strFromU8(files[SLIDE]!).match(
      /<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/g,
    )
    expect(blocks).toHaveLength(1)
    const saved = readBlock(files)
    // now looking from +x
    expect(saved.camera.pos[0]).toBeGreaterThan(Math.abs(saved.camera.pos[2]) * 100)
    expect(saved.camera.pos[0]).toBeCloseTo(180000000, -2)
    // the model and the parts Slides does not edit are kept
    expect(files[saved.glbPartPath]).toEqual(GLB)
    expect(saved.transform).toEqual(model.transform)
    expect(saved.extLst).toBe(model.extLst)
    expect(saved.descr).toBe('A cube')
  })

  it('an imported 3D model exports its PowerPoint parts back', async () => {
    const { bytes, model } = await powerPointDeck()
    const { doc } = await importPptx(bytes)
    const out = unzipSync((await exportPptx(doc)).bytes)
    const m = readBlock(out)
    // the camera as it came, while the orbit is the one read
    expect(m.camera).toEqual(model.camera)
    expect(m.transform).toEqual(model.transform)
    expect(m.viewport).toEqual(model.viewport)
    expect(m.ambientLight).toEqual(model.ambientLight)
    expect(m.lights).toEqual(model.lights)
    expect(m.raster).toEqual(model.raster)
    expect(m.extLst).toBe(model.extLst)
    expect(m.descr).toBe(model.descr)
    expect(out[m.glbPartPath]).toEqual(GLB)
    expect(out[m.fallbackPicturePath]).toEqual(PNG)
  })

  it('a model without a poster is written with a transparent 1 × 1 PNG and named in the notice', async () => {
    const el = element()
    delete el.poster
    delete el.posterOf
    const { out, files } = await exported(el)
    expect(out.notice).toEqual([{ page: 0, kind: 'image-source', element: 'Cube' }])
    const m = readBlock(files)
    expect(files[m.glbPartPath]).toEqual(GLB)
    const png = files[m.fallbackPicturePath]!
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const ihdr = new DataView(png.buffer, png.byteOffset + 16, 8)
    expect([ihdr.getUint32(0), ihdr.getUint32(4)]).toEqual([1, 1])
  })

  it('a deleted imported 3D model takes its GLB, picture and relationships out of the saved deck', async () => {
    const { bytes, model } = await powerPointDeck()
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const page = doc.pages[0]!
    page.elements = page.elements.filter((e) => e.type !== 'model3d')
    const files = unzipSync((await savePptxOnto(doc, base)).bytes)
    expect(strFromU8(files[SLIDE]!)).not.toContain('am3d:model3d')
    expect(Object.keys(files).filter((k) => /\.glb$/i.test(k))).toEqual([])
    expect(files[model.fallbackPicturePath]).toBeUndefined()
    const rels = relsOf(files)
    expect(rels).not.toContain(MODEL3D_REL_TYPE)
    expect(rels).not.toContain(model.glbPartPath.split('/').pop())
    expect(rels).not.toContain(model.fallbackPicturePath.split('/').pop())
  })

  it('an imported 3D model given a new model and poster saves them onto the original', async () => {
    const { bytes, model } = await powerPointDeck()
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const el = doc.pages[0]!.elements.find((e) => e.type === 'model3d') as Model3dElement
    const glb2 = glb(-5)
    el.src = `data:model/gltf-binary;base64,${toBase64(glb2)}`
    el.bounds = glbBounds(glb2)
    el.poster = POSTER2
    el.posterOf = posterKey(el)
    const files = unzipSync((await savePptxOnto(doc, base)).bytes)
    const blocks = strFromU8(files[SLIDE]!).match(
      /<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/g,
    )
    expect(blocks).toHaveLength(1)
    const saved = readBlock(files)
    expect(files[saved.glbPartPath]).toEqual(glb2)
    expect(files[saved.fallbackPicturePath]).toEqual(PNG2)
    // the replaced model and picture must not stay behind in the shared deck
    expect(Object.keys(files).filter((k) => /\.glb$/i.test(k))).toEqual([saved.glbPartPath])
    expect(Object.values(files).some((b) => sameBytes(b, PNG))).toBe(false)
    expect(saved.descr).toBe(model.descr)
  })
})
