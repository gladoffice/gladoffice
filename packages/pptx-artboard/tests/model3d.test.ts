// SPDX-License-Identifier: Apache-2.0
// PowerPoint 365 3D models (docs/spec/pptx-3d.md).
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createShape } from '@gladoffice/artboard/model'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { exportPptx, importPptx, savePptxOnto, type PptxBase } from '../src/index'
import {
  addModel3dToPackage,
  GLB_CONTENT_TYPE,
  MODEL3D_REL_TYPE,
  nextMediaPath,
  readModel3d,
  type Model3d,
} from '../src/model3d'
import {
  am3dCameraToThree,
  am3dModelMatrix,
  EMU_PER_METER,
  threeCameraToAm3d,
} from '../src/model3d-camera'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)
// a GLB header ("glTF", version 2, length 12); the content is never parsed here
const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 12, 0, 0, 0])

const RELS = (extra: string) =>
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout7.xml"/>' +
  extra +
  '</Relationships>'

/**
 * A 3D model block shaped like the one in Microsoft's Open XML SDK sample
 * (samples/AnimatedModel3DExample, its values): creation ids, p14 modId, an embedded
 * animation and three point lights. Not a file saved by PowerPoint (docs/spec/pptx-3d.md).
 */
const SDK_SHAPED =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">' +
  '<mc:Choice xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d" Requires="am3d">' +
  '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="2" name="3D Model 1" descr="Flying bee">' +
  '<a:extLst><a:ext uri="{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236}"><a16:creationId xmlns:a16="http://schemas.microsoft.com/office/drawing/2014/main" id="{6F1D2C1A-0000-4000-8000-000000000001}"/></a:ext></a:extLst>' +
  '</p:cNvPr><p:cNvGraphicFramePr/><p:nvPr><p:extLst><p:ext uri="{D42A27DB-BD31-4B8C-83A1-F6EECF244321}"><p14:modId xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" val="3636546711"/></p:ext></p:extLst></p:nvPr></p:nvGraphicFramePr>' +
  '<p:xfrm><a:off x="4016654" y="1698584"/><a:ext cx="4158691" cy="3460830"/></p:xfrm>' +
  '<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/drawing/2017/model3d">' +
  '<am3d:model3d r:embed="rId2"><am3d:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4158691" cy="3460830"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></am3d:spPr>' +
  '<am3d:camera><am3d:pos x="0" y="0" z="67740115"/><am3d:up dx="0" dy="36000000" dz="0"/><am3d:lookAt x="0" y="0" z="0"/><am3d:perspective fov="2700000"/></am3d:camera>' +
  '<am3d:trans><am3d:meterPerModelUnit n="30569" d="1000000"/><am3d:preTrans dx="-98394" dy="-14223043" dz="-1124542"/>' +
  '<am3d:scale><am3d:sx n="1000000" d="1000000"/><am3d:sy n="1000000" d="1000000"/><am3d:sz n="1000000" d="1000000"/></am3d:scale>' +
  '<am3d:rot/><am3d:postTrans dx="0" dy="0" dz="0"/></am3d:trans>' +
  '<am3d:raster rName="Office3DRenderer" rVer="16.0.8326"><am3d:blip r:embed="rId3"/></am3d:raster>' +
  '<am3d:extLst><a:ext uri="{9A65AA19-BECB-4387-8358-8AD5134E1D82}"><a3danim:embedAnim xmlns:a3danim="http://schemas.microsoft.com/office/drawing/2018/animation/model3d" animId="0"><a3danim:animPr xmlns:a3danim="http://schemas.microsoft.com/office/drawing/2018/animation" length="1899" count="indefinite"/></a3danim:embedAnim></a:ext>' +
  '<a:ext uri="{E9DE012E-A134-456F-84FE-255F9AAD75C6}"><a3danim:posterFrame xmlns:a3danim="http://schemas.microsoft.com/office/drawing/2018/animation/model3d" animId="0"/></a:ext></am3d:extLst>' +
  '<am3d:objViewport viewportSz="5418666"/>' +
  '<am3d:ambientLight><am3d:clr><a:scrgbClr r="50000" g="50000" b="50000"/></am3d:clr><am3d:illuminance n="500000" d="1000000"/></am3d:ambientLight>' +
  '<am3d:ptLight rad="0"><am3d:clr><a:scrgbClr r="100000" g="75000" b="50000"/></am3d:clr><am3d:intensity n="9765625" d="1000000"/><am3d:pos x="21959998" y="70920001" z="16344003"/></am3d:ptLight>' +
  '<am3d:ptLight rad="0"><am3d:clr><a:scrgbClr r="40000" g="60000" b="95000"/></am3d:clr><am3d:intensity n="12250000" d="1000000"/><am3d:pos x="-37964106" y="51130435" z="57631972"/></am3d:ptLight>' +
  '<am3d:ptLight rad="0"><am3d:clr><a:scrgbClr r="86837" g="72700" b="100000"/></am3d:clr><am3d:intensity n="3125000" d="1000000"/><am3d:pos x="-37739122" y="58056624" z="-34769649"/></am3d:ptLight>' +
  '</am3d:model3d></a:graphicData></a:graphic></p:graphicFrame></mc:Choice>' +
  '<mc:Fallback><p:pic><p:nvPicPr><p:cNvPr id="2" name="3D Model 1" descr="Flying bee"/>' +
  '<p:cNvPicPr><a:picLocks noGrp="1" noRot="1" noChangeAspect="1" noMove="1" noResize="1" noEditPoints="1" noAdjustHandles="1" noChangeArrowheads="1" noChangeShapeType="1" noCrop="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
  '<p:blipFill><a:blip r:embed="rId3"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>' +
  '<p:spPr><a:xfrm><a:off x="4016654" y="1698584"/><a:ext cx="4158691" cy="3460830"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></mc:Fallback></mc:AlternateContent>'

const SDK_RELS = RELS(
  `<Relationship Id="rId2" Type="${MODEL3D_REL_TYPE}" Target="../media/model3d1.glb"/>` +
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>',
)

/** A model with every optional part filled, for the writer. */
function fullModel(): Model3d {
  return {
    id: 7,
    name: 'Teapot & cup',
    descr: 'A "teapot"',
    frame: { x: 914400, y: 457200, cx: 3657600, cy: 2743200, rot: 5400000 },
    glbPartPath: 'ppt/media/model3d1.glb',
    fallbackPicturePath: 'ppt/media/image1.png',
    raster: { rName: 'Office3DRenderer', rVer: '16.0.8326' },
    camera: {
      pos: [1000000, 2000000, 72000000],
      up: [0, 36000000, 0],
      lookAt: [0, 0, 0],
      projection: { type: 'perspective', fov: 2700000 },
    },
    transform: {
      meterPerModelUnit: { n: 1, d: 100 },
      preTrans: [-10, 20, -30],
      scale: [
        { n: 2, d: 1 },
        { n: 1, d: 1 },
        { n: 1, d: 2 },
      ],
      rot: [5400000, 0, -1800000],
      postTrans: [100, 200, 300],
    },
    viewport: { type: 'object', size: 5418666 },
    ambientLight: {
      color: { type: 'scrgb', r: 50000, g: 50000, b: 50000 },
      illuminance: { n: 1, d: 2 },
    },
    lights: [
      {
        type: 'point',
        color: { type: 'srgb', val: 'FFCC00' },
        intensity: { n: 9765625, d: 1000000 },
        pos: [1, 2, 3],
        rad: 0,
      },
      {
        type: 'directional',
        color: { type: 'scrgb', r: 100000, g: 100000, b: 100000 },
        illuminance: { n: 3, d: 1 },
        pos: [0, 36000000, 0],
        lookAt: [0, 0, 0],
        angularRad: 60000,
        enabled: false,
      },
      {
        type: 'spot',
        color: { type: 'raw', xml: '<a:schemeClr val="accent1"/>' },
        intensity: { n: 5, d: 1 },
        pos: [4, 5, 6],
        lookAt: [0, 0, 0],
        rad: 12700,
        spotAng: 1800000,
        enabled: true,
      },
      {
        type: 'point',
        color: { type: 'srgb', val: '0000FF' },
        intensity: { n: 1, d: 1 },
        pos: [7, 8, 9],
        rad: 0,
      },
    ],
    spPrExtra: '<a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln>',
    extLst:
      '<a:ext uri="{E9DE012E-A134-456F-84FE-255F9AAD75C6}"><a3danim:posterFrame xmlns:a3danim="http://schemas.microsoft.com/office/drawing/2018/animation/model3d" animId="0"/></a:ext>',
  }
}

/** A one-slide deck with a 3D model on it. */
async function deckWithModel(model: Model3d = fullModel()) {
  const doc = createDocument({ width: 1920, height: 1080, name: '3D' })
  doc.pages[0]!.elements.push(createShape({ shapeId: 'rect', fill: '#336699', name: 'Box' }))
  const files = unzipSync((await exportPptx(doc)).bytes)
  const placed: Model3d = {
    ...model,
    glbPartPath: nextMediaPath(Object.keys(files), 'model3d', 'glb'),
    fallbackPicturePath: nextMediaPath(Object.keys(files), 'image', 'png'),
  }
  addModel3dToPackage(files, 'ppt/slides/slide1.xml', placed, { glb: GLB, picture: PNG })
  return { bytes: zipSync(files), model: placed }
}

const relsOf = (files: Record<string, Uint8Array>) =>
  strFromU8(files['ppt/slides/_rels/slide1.xml.rels']!)
const blockOf = (xml: string) =>
  /<mc:AlternateContent[\s\S]*?<\/mc:AlternateContent>/.exec(xml)?.[0] ?? ''

describe('PowerPoint 3D models', () => {
  it('a model3d frame reads its GLB part, fallback picture, camera and transform', () => {
    const m = readModel3d(SDK_SHAPED, { slidePath: 'ppt/slides/slide1.xml', relsXml: SDK_RELS })!
    expect(m).toMatchObject({
      id: 2,
      name: '3D Model 1',
      descr: 'Flying bee',
      frame: { x: 4016654, y: 1698584, cx: 4158691, cy: 3460830 },
      glbPartPath: 'ppt/media/model3d1.glb',
      fallbackPicturePath: 'ppt/media/image1.png',
      raster: { rName: 'Office3DRenderer', rVer: '16.0.8326' },
      camera: {
        pos: [0, 0, 67740115],
        up: [0, 36000000, 0],
        lookAt: [0, 0, 0],
        projection: { type: 'perspective', fov: 2700000 },
      },
      transform: {
        meterPerModelUnit: { n: 30569, d: 1000000 },
        preTrans: [-98394, -14223043, -1124542],
        rot: [0, 0, 0],
        postTrans: [0, 0, 0],
      },
      viewport: { type: 'object', size: 5418666 },
      ambientLight: {
        color: { type: 'scrgb', r: 50000, g: 50000, b: 50000 },
        illuminance: { n: 500000, d: 1000000 },
      },
    })
    expect(m.transform.scale).toEqual([
      { n: 1000000, d: 1000000 },
      { n: 1000000, d: 1000000 },
      { n: 1000000, d: 1000000 },
    ])
    expect(m.lights).toHaveLength(3)
    expect(m.lights[1]).toEqual({
      type: 'point',
      color: { type: 'scrgb', r: 40000, g: 60000, b: 95000 },
      intensity: { n: 12250000, d: 1000000 },
      pos: [-37964106, 51130435, 57631972],
      rad: 0,
    })
    expect(m.extLst).toContain('a3danim:embedAnim')
    expect(m.spPrExtra).toBeUndefined()
    expect(m.rasterPicturePath).toBeUndefined()
    // another prefix for the am3d namespace reads the same
    const other = SDK_SHAPED.replaceAll('am3d:', 'm3:')
      .replace('xmlns:am3d=', 'xmlns:m3=')
      .replace('Requires="am3d"', 'Requires="m3"')
    expect(readModel3d(other, { slidePath: 'ppt/slides/slide1.xml', relsXml: SDK_RELS })).toEqual(m)
    // not a 3D model
    expect(
      readModel3d('<mc:AlternateContent/>', {
        slidePath: 'ppt/slides/slide1.xml',
        relsXml: SDK_RELS,
      }),
    ).toBeNull()
  })

  it('a written model3d frame reads back the same', () => {
    for (const model of [
      fullModel(),
      {
        ...fullModel(),
        descr: undefined,
        raster: undefined,
        spPrExtra: undefined,
        extLst: undefined,
        ambientLight: undefined,
        lights: [],
        viewport: { type: 'window' as const },
        camera: {
          ...fullModel().camera,
          projection: { type: 'orthographic' as const, size: { n: 3, d: 2 } },
        },
        transform: {},
        frame: { x: 0, y: 0, cx: 100, cy: 200 },
      },
      { ...fullModel(), rasterPicturePath: 'ppt/media/image9.jpeg' },
    ]) {
      const clean = JSON.parse(JSON.stringify(model)) as Model3d
      const relsXml = RELS('<Relationship Id="rId5" Type="x" Target="y"/>')
      const { written, rels } = addModel3dToPackageFree(clean, relsXml)
      expect(written.relationships.map((r) => r.id)).toEqual(
        clean.rasterPicturePath ? ['rId6', 'rId7', 'rId8'] : ['rId6', 'rId7'],
      )
      expect(
        readModel3d(written.slideXmlFragment, {
          slidePath: 'ppt/slides/slide1.xml',
          relsXml: rels,
        }),
      ).toEqual(clean)
    }
    // the SDK-shaped block reads, writes and reads back the same too
    const m = readModel3d(SDK_SHAPED, { slidePath: 'ppt/slides/slide1.xml', relsXml: SDK_RELS })!
    const { written, rels } = addModel3dToPackageFree(m, RELS(''))
    expect(
      readModel3d(written.slideXmlFragment, { slidePath: 'ppt/slides/slide1.xml', relsXml: rels }),
    ).toEqual(m)
  })

  it('a written deck declares the GLB content type and relationship', async () => {
    const { bytes, model } = await deckWithModel()
    const files = unzipSync(bytes)
    expect(model.glbPartPath).toBe('ppt/media/model3d1.glb')
    expect(files[model.glbPartPath]).toEqual(GLB)
    expect(files[model.fallbackPicturePath]).toEqual(PNG)
    expect(strFromU8(files['[Content_Types].xml']!)).toContain(
      `<Default Extension="glb" ContentType="${GLB_CONTENT_TYPE}"/>`,
    )
    expect(GLB_CONTENT_TYPE).toBe('model/gltf-binary')
    const rels = relsOf(files)
    expect(rels).toMatch(
      new RegExp(
        `Type="${MODEL3D_REL_TYPE.replaceAll('.', '\\.')}" Target="\\.\\./media/model3d1\\.glb"`,
      ),
    )
    const slide = strFromU8(files['ppt/slides/slide1.xml']!)
    const block = blockOf(slide)
    expect(block).toContain(
      '<mc:Choice xmlns:am3d="http://schemas.microsoft.com/office/drawing/2017/model3d" Requires="am3d">',
    )
    expect(block).toContain(
      '<a:graphicData uri="http://schemas.microsoft.com/office/drawing/2017/model3d">',
    )
    expect(block).toContain('<mc:Fallback><p:pic>')
    expect(readModel3d(block, { slidePath: 'ppt/slides/slide1.xml', relsXml: rels })).toEqual(model)
    // the ISO parts (the fallback picture, the frame around am3d) pass the schemas
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    // Slides opens it as a 3D model in the frame's place (docs/spec/scene3d-embed.md)
    const { doc } = await importPptx(bytes)
    const model3d = doc.pages[0]!.elements.find((e) => e.type === 'model3d')
    expect(model3d).toMatchObject({ x: 144, y: 72, width: 576, height: 432 })
  })

  it('a 3D model in a pptx survives open and save', async () => {
    const { bytes, model } = await deckWithModel()
    const before = unzipSync(bytes)
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    // unchanged
    const same = unzipSync((await savePptxOnto(doc, base)).bytes)
    // another element on the slide changed, so the slide is written again
    const box = doc.pages[0]!.elements.find((e) => e.type !== 'image')!
    box.x += 100
    const edited = unzipSync((await savePptxOnto(doc, base)).bytes)
    expect(strFromU8(edited['ppt/slides/slide1.xml']!)).not.toBe(
      strFromU8(before['ppt/slides/slide1.xml']!),
    )
    for (const after of [same, edited]) {
      const slide = strFromU8(after['ppt/slides/slide1.xml']!)
      expect(blockOf(slide)).toBe(blockOf(strFromU8(before['ppt/slides/slide1.xml']!)))
      expect(after[model.glbPartPath]).toEqual(GLB)
      expect(after[model.fallbackPicturePath]).toEqual(PNG)
      expect(strFromU8(after['[Content_Types].xml']!)).toContain(
        `ContentType="${GLB_CONTENT_TYPE}"`,
      )
      expect(
        readModel3d(blockOf(slide), { slidePath: 'ppt/slides/slide1.xml', relsXml: relsOf(after) }),
      ).toEqual(model)
    }
  })

  it('a moved 3D model moves in both PowerPoint branches', async () => {
    const { bytes, model } = await deckWithModel()
    const { doc, source } = await importPptx(bytes)
    const base: PptxBase = { bytes, source, snapshot: structuredClone(doc) }
    const picture = doc.pages[0]!.elements.find((e) => e.type === 'model3d')!
    picture.x += 50
    picture.width += 100
    const after = unzipSync((await savePptxOnto(doc, base)).bytes)
    const block = blockOf(strFromU8(after['ppt/slides/slide1.xml']!))
    const moved = readModel3d(block, {
      slidePath: 'ppt/slides/slide1.xml',
      relsXml: relsOf(after),
    })!
    const frame = { ...model.frame, x: model.frame.x + 50 * 6350, cx: model.frame.cx + 100 * 6350 }
    expect(moved).toEqual({ ...model, frame })
    // the fallback picture has the same frame as the 3D frame, and am3d:spPr its size
    const fallback = /<mc:Fallback>[\s\S]*<\/mc:Fallback>/.exec(block)![0]
    expect(fallback).toContain(
      `<a:off x="${frame.x}" y="${frame.y}"/><a:ext cx="${frame.cx}" cy="${frame.cy}"/>`,
    )
    expect(block).toContain(
      `<am3d:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${frame.cx}" cy="${frame.cy}"/>`,
    )
    expect(after[model.glbPartPath]).toEqual(GLB)
  })

  it('the am3d camera converts to a three.js camera and back', () => {
    const camera = readModel3d(SDK_SHAPED, {
      slidePath: 'ppt/slides/slide1.xml',
      relsXml: SDK_RELS,
    })!.camera
    const three = am3dCameraToThree(camera, { cx: 4158691, cy: 3460830 })
    expect(three.type).toBe('perspective')
    expect(three.position[2]).toBeCloseTo(67740115 / EMU_PER_METER, 9)
    expect(three.up).toEqual([0, 1, 0])
    expect(three.target).toEqual([0, 0, 0])
    expect(three.fov).toBe(45)
    expect(three.aspect).toBeCloseTo(4158691 / 3460830, 9)
    expect(threeCameraToAm3d(three)).toEqual(camera)
    const ortho = {
      ...camera,
      projection: { type: 'orthographic' as const, size: { n: 500000, d: 1000000 } },
    }
    const flat = am3dCameraToThree(ortho, { cx: 1, cy: 1 })
    expect(flat.height).toBe(2)
    expect(threeCameraToAm3d(flat)).toEqual(ortho)

    // the model matrix: model units to metres, then preTrans, scale, rotate, postTrans
    const apply = (mat: number[], [x, y, z]: number[]) =>
      [0, 1, 2].map((r) => mat[r]! * x! + mat[4 + r]! * y! + mat[8 + r]! * z! + mat[12 + r]!)
    const close = (a: number[], b: number[]) => a.forEach((v, k) => expect(v).toBeCloseTo(b[k]!, 9))
    close(apply(am3dModelMatrix({}), [1, 2, 3]), [1, 2, 3])
    close(apply(am3dModelMatrix({ meterPerModelUnit: { n: 1, d: 100 } }), [100, 0, 0]), [1, 0, 0])
    close(
      apply(
        am3dModelMatrix({
          preTrans: [EMU_PER_METER, 0, 0],
          scale: [
            { n: 2, d: 1 },
            { n: 1, d: 1 },
            { n: 1, d: 1 },
          ],
          rot: [0, 90 * 60000, 0],
          postTrans: [0, 0, EMU_PER_METER],
        }),
        [0, 0, 0],
      ),
      // (0+1 m) × 2 = 2 on x; 90° about y takes +x to −z; then +1 m on z
      [0, 0, -1],
    )
    // x first, then y, then z (unverified order, docs/spec/pptx-3d.md)
    close(apply(am3dModelMatrix({ rot: [90 * 60000, 0, 90 * 60000] }), [0, 1, 0]), [0, 0, 1])
  })
})

/** writeModel3d through the package helper on a minimal package, returning the new rels. */
function addModel3dToPackageFree(model: Model3d, relsXml: string) {
  const enc = new TextEncoder()
  const files: Record<string, Uint8Array> = {
    'ppt/slides/slide1.xml': enc.encode('<p:sld><p:cSld><p:spTree></p:spTree></p:cSld></p:sld>'),
    'ppt/slides/_rels/slide1.xml.rels': enc.encode(relsXml),
    '[Content_Types].xml': enc.encode(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>',
    ),
  }
  const written = addModel3dToPackage(files, 'ppt/slides/slide1.xml', model, {
    glb: GLB,
    picture: PNG,
  })
  return { written, rels: strFromU8(files['ppt/slides/_rels/slide1.xml.rels']!) }
}
