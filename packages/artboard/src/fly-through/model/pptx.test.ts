// SPDX-License-Identifier: Apache-2.0
// A 3D object fly-through in PowerPoint (docs/spec/fly-through.md, 5), written by pptx-artboard.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportPptx } from '@gladoffice/pptx-artboard'
import { readModel3d } from '@gladoffice/pptx-artboard/model3d'
import { toBase64 } from '@gladoffice/platform/base64'
import type { ModelFlyThrough } from '../../types-fly-through'
import { createDocument, createPage } from '../../utils/factory'
import { flyThroughStops } from '../edit'
import { flyThroughTrack } from '../track'
import { withFlyThroughModels } from './pptx'
import { CUBE_SRC } from './test-glb'

const POSTER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

describe('a 3D object fly-through in PowerPoint', () => {
  it('a model fly-through exports a 3D model on every slide with Morph', async () => {
    const doc = createDocument({ width: 1600, height: 900 })
    doc.kind = 'deck'
    doc.pages = [createPage(), createPage(), createPage()]
    const [a, b] = doc.pages.map((p) => p.id)
    const flyThrough: ModelFlyThrough = {
      kind: 'model',
      src: CUBE_SRC,
      bounds: { center: [0, 0, 0], radius: Math.sqrt(3) },
      stops: {
        [a!]: { poster: POSTER },
        [b!]: { pose: { x: 400, y: 300, size: 300, rx: 0, ry: 90, rz: 0 }, duration: 2000 },
      },
    }
    doc.flyThrough = flyThrough
    const track = flyThroughTrack(flyThrough, flyThroughStops(doc), doc)
    const copy = withFlyThroughModels(doc, flyThrough, track)
    expect(copy.flyThrough).toBeUndefined()
    expect(doc.flyThrough).toBe(flyThrough)
    expect(doc.pages[0]!.elements).toHaveLength(0)

    const files = unzipSync((await exportPptx(copy)).bytes)
    const slides = [1, 2, 3].map((n) => `ppt/slides/slide${n}.xml`)
    const models = slides.map((path) => {
      const xml = strFromU8(files[path]!)
      // Morph, PowerPoint's own, as the arriving slide's transition
      expect(xml).toMatch(/<p159:morph\b/)
      const block =
        /<mc:AlternateContent(?:(?!<\/mc:AlternateContent>)[\s\S])*?am3d:model3d[\s\S]*?<\/mc:AlternateContent>/.exec(
          xml,
        )![0]
      const relsXml = strFromU8(files[path.replace('slides/', 'slides/_rels/') + '.rels']!)
      return readModel3d(block, { slidePath: path, relsXml })!
    })
    for (const model of models) {
      expect(model.name).toBe('!!fly-through-object')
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
