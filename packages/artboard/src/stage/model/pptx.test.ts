// SPDX-License-Identifier: Apache-2.0
// A 3D object stage in PowerPoint (docs/spec/slides-stage.md, 5), written by pptx-artboard.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx } from '@gladoffice/pptx-artboard'
import { readModel3d } from '@gladoffice/pptx-artboard/model3d'
import { toBase64 } from '@gladoffice/platform/base64'
import type { ModelStage } from '../../types-stage'
import { createDocument, createPage } from '../../utils/factory'
import { stageStops } from '../edit'
import { stageTrack } from '../track'
import { withStageModels } from './pptx'

/** a GLB whose JSON names one cube (no binary chunk: only its bounds are read) */
function glb(): Uint8Array {
  let text = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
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
const POSTER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('a 3D object stage in PowerPoint', () => {
  it('a model stage exports a 3D model on every slide with Morph', async () => {
    const doc = createDocument({ width: 1600, height: 900 })
    doc.kind = 'deck'
    doc.pages = [createPage(), createPage(), createPage()]
    const [a, b] = doc.pages.map((p) => p.id)
    const stage: ModelStage = {
      kind: 'model',
      src: `data:model/gltf-binary;base64,${toBase64(glb())}`,
      bounds: { center: [0, 0, 0], radius: Math.sqrt(3) },
      stops: {
        [a!]: { poster: POSTER },
        [b!]: { pose: { x: 400, y: 300, size: 300, rx: 0, ry: 90, rz: 0 }, duration: 2000 },
      },
    }
    doc.stage = stage
    const track = stageTrack(stage, stageStops(doc), doc)
    const copy = withStageModels(doc, stage, track)
    expect(copy.stage).toBeUndefined()
    expect(doc.stage).toBe(stage)
    expect(doc.pages[0]!.elements).toHaveLength(0)

    const files = unzipSync((await exportPptx(copy)).bytes)
    const slides = [1, 2, 3].map((n) => `ppt/slides/slide${n}.xml`)
    const models = slides.map((path) => {
      const xml = strFromU8(files[path]!)
      // Morph, PowerPoint's own, as the arriving slide's transition
      expect(xml).toMatch(/<p159:morph\b/)
      const block = /<mc:AlternateContent(?:(?!<\/mc:AlternateContent>)[\s\S])*?am3d:model3d[\s\S]*?<\/mc:AlternateContent>/.exec(xml)![0]
      const relsXml = strFromU8(files[path.replace('slides/', 'slides/_rels/') + '.rels']!)
      return readModel3d(block, { slidePath: path, relsXml })!
    })
    for (const model of models) {
      expect(model.name).toBe('!!stage-object')
      expect(model.frame).toMatchObject({ x: 0, y: 0 })
    }
    // the first two slides' poses differ; the third takes the second's
    expect(models[1]!.transform.rot).toEqual([0, 90 * 60000, 0])
    expect(models[2]!.transform).toEqual(models[1]!.transform)
    expect(models[0]!.transform.postTrans).not.toEqual(models[1]!.transform.postTrans)
    // the first stop's poster is its fallback picture
    const picture = files[models[0]!.fallbackPicturePath]!
    expect(toBase64(picture)).toBe(POSTER.slice(POSTER.indexOf(',') + 1))
  })
})
