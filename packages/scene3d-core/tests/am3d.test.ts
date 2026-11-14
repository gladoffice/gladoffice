// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { AM3D_NS, model3dXml, readModel3d, type Model3d } from '../src/am3d'

const model: Model3d = {
  id: 7,
  name: '3D Model 1',
  frame: { x: 0, y: 0, cx: 1905000, cy: 1428750 },
  glbPartPath: 'word/media/model3d1.glb',
  fallbackPicturePath: 'word/media/image1.png',
  raster: { rName: 'GladOffice', rVer: '1.0' },
  camera: {
    pos: [0, 0, 36000000],
    up: [0, 36000000, 0],
    lookAt: [0, 0, 0],
    projection: { type: 'perspective', fov: 2700000 },
  },
  transform: {},
  viewport: { type: 'window' },
  lights: [],
}

const drawing = (graphic: string, uri: string) =>
  `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1905000" cy="1428750"/>` +
  `<wp:docPr id="7" name="3D Model 1"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="${uri}">` +
  `${graphic}</a:graphicData></a:graphic></wp:inline></w:drawing>`

describe('am3d', () => {
  it('a Word graphic frame reads as a 3D model', () => {
    const xml =
      `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">` +
      `<mc:Choice xmlns:am3d="${AM3D_NS}" Requires="am3d">${drawing(model3dXml(model, 'rId9', 'rId8'), AM3D_NS)}</mc:Choice>` +
      `<mc:Fallback>${drawing('<pic:pic><pic:blipFill><a:blip r:embed="rId8"/></pic:blipFill></pic:pic>', 'pic')}</mc:Fallback>` +
      `</mc:AlternateContent>`
    const rels =
      '<Relationships><Relationship Id="rId8" Type="image" Target="media/image1.png"/>' +
      '<Relationship Id="rId9" Type="model3d" Target="media/model3d1.glb"/></Relationships>'
    const read = readModel3d(xml, { slidePath: 'word/document.xml', relsXml: rels })
    expect(read).toEqual(model)
  })
})
