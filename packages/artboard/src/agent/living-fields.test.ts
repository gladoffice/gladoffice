// SPDX-License-Identifier: Apache-2.0
// Agents make a picture a Living Photo (docs/spec/living-photo.md, 2.1).
import { describe, expect, it, vi } from 'vitest'
import { presetLayers } from '@gladoffice/living-photo'
import type { ArtboardDocument, ImageElement } from '../types'
import { createDocument, createImage } from '../utils/factory'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: false,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_LIVING: true,
}))

const { applyDesignOps, describeDesign } = await import('./design-ops')
const { designElementFields } = await import('./design-element-fields')

const PHOTO = 'data:image/png;base64,cGhvdG8='
const MASKS = 'data:image/png;base64,bWFza3M='

function design(over: Partial<ImageElement> = {}): ArtboardDocument {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [createImage({ id: 'img', src: PHOTO, ...over })]
  return doc
}
const run = (doc: ArtboardDocument, op: unknown) => {
  const result = applyDesignOps(doc, [op])
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
const set = (doc: ArtboardDocument, living: unknown) =>
  run(doc, { op: 'updateElement', id: 'img', set: { living } })
const picture = (doc: ArtboardDocument, id = 'img') =>
  doc.pages[0]!.elements.find((el) => el.id === id) as ImageElement

describe('the living field', () => {
  it('updateElement makes a picture living with its clock step, and null removes both', () => {
    const on = set(design(), { preset: 'lake', horizon: 0.4, sun: [0.2, 0.1] })
    expect(picture(on).living).toMatchObject({
      v: 1,
      layers: presetLayers('lake'),
      horizon: 0.4,
      sun: [0.2, 0.1],
    })
    expect(picture(on).animation).toMatchObject({ effect: 'living-photo', trigger: 'loop' })
    const off = set(on, null)
    expect(picture(off).living).toBeUndefined()
    expect(picture(off).animation).toBeUndefined()
  })

  it('a change keeps the painted masks and the loop length, and design read names them only', () => {
    const doc = design({
      living: { v: 1, seed: 7, layers: presetLayers('sea'), masks: MASKS },
      animation: { effect: 'living-photo', trigger: 'loop', duration: 8000, delay: 0, order: 0 },
    })
    const out = set(doc, { layers: [{ kind: 'clouds', amount: 1 }] })
    expect(picture(out).living).toMatchObject({ seed: 7, masks: MASKS })
    expect(picture(out).living!.layers).toEqual([{ kind: 'clouds', amount: 1, speed: 1, drift: 0 }])
    expect(picture(out).animation!.duration).toBe(8000)
    const read = JSON.stringify(describeDesign(out))
    expect(read).toContain('"kind":"clouds"')
    expect(read).not.toContain(MASKS)
  })

  it('addElement takes living, and a layer that does not exist is refused', () => {
    const added = run(design(), {
      op: 'addElement',
      page: 0,
      element: { type: 'image', id: 'sea', src: PHOTO, living: { preset: 'sea' } },
    })
    expect(picture(added, 'sea').living!.layers).toEqual(presetLayers('sea'))
    const deep = set(design(), { layers: [{ kind: 'depth', amount: 0.5 }], horizon: 0.3 })
    expect(picture(deep).living!.layers).toEqual([{ kind: 'depth', amount: 0.5 }])
    expect(() => set(design(), { layers: [{ kind: 'lava' }] })).toThrow(/water, clouds/)
    expect(() => set(design({ src: '' }), { preset: 'sea' })).toThrow(/photo/)
  })

  it('the field list explains it', () => {
    expect(designElementFields().join('\n')).toContain('living (an image with a photo')
  })
})
