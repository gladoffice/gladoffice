// SPDX-License-Identifier: Apache-2.0
// The light field ops of the video op group (docs/spec/video.md, 14, AI, the CLI and MCP),
// and a film with a light field through the design check.
import { beforeAll, describe, expect, it } from 'vitest'
import type { ArtboardDocument, LightFieldElement } from '../types'
import { createDocument, createShape, createText } from '../utils/factory'
import { summarize } from './element-summary'
import { motionCheck } from '../video/motion-check'
import { critiqueDesign, estimateLayouter } from './critic'
import { applyDesignOps, designOpCatalogBody } from './design-ops'
import { checkDesign } from './validate'
import { registerVideoOps } from './video-ops'

beforeAll(() => registerVideoOps())

function video(): ArtboardDocument {
  const doc: ArtboardDocument = {
    ...createDocument({ name: 'Light', width: 1920, height: 1080 }),
    kind: 'video',
  }
  doc.pages[0]!.advanceAfter = 4000
  doc.pages[0]!.background = '#05060a'
  return doc
}

const run = (doc: ArtboardDocument, ops: Record<string, unknown>[]) => {
  const r = applyDesignOps(doc, ops)
  if ('failure' in r) throw new Error(r.failure.error)
  return r
}
const refused = (doc: ArtboardDocument, op: Record<string, unknown>) => {
  const r = applyDesignOps(doc, [op])
  return 'failure' in r ? r.failure : null
}
const fieldOf = (doc: ArtboardDocument, id = 'lf') =>
  doc.pages[0]!.elements.find((e) => e.id === id) as LightFieldElement

const RIBBON = { layers: [{ kind: 'strands', form: 'ribbon', count: 90 }] }

describe('light field ops', () => {
  it('addLightField and setLightField take speed', () => {
    const { doc } = run(video(), [
      { op: 'addLightField', page: 0, id: 'lf', field: { ...RIBBON, speed: 2 } },
    ])
    expect(fieldOf(doc).field.speed).toBe(2)
    expect(summarize(fieldOf(doc))).toMatchObject({ speed: 2 })
    const patch = (speed: number | null) => ({ op: 'setLightField', id: 'lf', field: { speed } })
    const slow = run(doc, [patch(0.25)]).doc
    expect(fieldOf(slow).field.speed).toBe(0.25)
    expect(fieldOf(run(slow, [patch(null)]).doc).field).not.toHaveProperty('speed')
    expect(summarize(fieldOf(run(slow, [patch(1)]).doc))).not.toHaveProperty('speed')
    expect(refused(doc, patch(5))?.error).toMatch(/speed/)
  })

  it('addLightField adds a light field filling the scene', () => {
    const { doc, records } = run(video(), [
      { op: 'addLightField', page: 0, id: 'lf', field: { ...RIBBON, bloom: 2, seed: 7 } },
    ])
    expect(records[0]).toMatchObject({ op: 'addLightField', created: 'lf' })
    const el = fieldOf(doc)
    expect(el).toMatchObject({ type: 'lightfield', x: 0, y: 0, width: 1920, height: 1080 })
    // through sanitizeField: the field as given
    expect(el.field).toEqual({
      layers: [{ kind: 'strands', form: 'ribbon', count: 90 }],
      seed: 7,
      bloom: 2,
    })
    // a number outside its range is refused with the range
    expect(
      refused(video(), { op: 'addLightField', page: 0, field: { ...RIBBON, bloom: 9 } })?.error,
    ).toMatch(/bloom/)
    // a box of its own; a field without a layer is refused; a deck has no light field op
    const boxed = run(video(), [
      { op: 'addLightField', page: 0, x: 100, y: 50, width: 400, height: 300, field: RIBBON },
    ]).doc.pages[0]!.elements[0]!
    expect(boxed).toMatchObject({ x: 100, y: 50, width: 400, height: 300 })
    expect(
      refused(video(), { op: 'addLightField', page: 0, field: { layers: [] } })?.error,
    ).toBeTruthy()
    expect(
      refused({ ...video(), kind: 'design' }, { op: 'addLightField', page: 0, field: RIBBON }),
    ).not.toBeNull()
  })

  it('addLightField takes dust sampled from a text that flows and converges onto another', () => {
    const dust = {
      kind: 'dust',
      count: 30000,
      from: { text: 'NORTHWIND', font: 'Inter', weight: 700, size: 252 },
      to: { text: 'HALCYON', weight: 600, size: 190, tracking: 54 },
      curl: 300,
      swirl: -420,
      radius: 380,
      trail: 0.1,
      stagger: 0.5,
      spiral: 1.5,
    }
    const { doc } = run(video(), [
      {
        op: 'addLightField',
        page: 0,
        id: 'lf',
        field: {
          layers: [dust],
          keys: {
            'layers.0.converge': [
              { at: 4300, value: 0 },
              { at: 7000, value: 1 },
            ],
            'layers.0.front': [
              { at: 2000, value: -1100 },
              { at: 3550, value: 1100 },
            ],
          },
        },
      },
    ])
    expect(fieldOf(doc).field.layers[0]).toEqual(dust)
    expect(Object.keys(fieldOf(doc).field.keys!)).toEqual(['layers.0.converge', 'layers.0.front'])
    // a picture comes as a data URL only; the flow's shape is never keyed
    const web = { ...dust, to: { picture: 'https://example.com/logo.png' } }
    expect(
      refused(video(), { op: 'addLightField', page: 0, field: { layers: [web] } })?.error,
    ).toMatch(/picture|to/)
    const keyed = run(video(), [
      { op: 'addLightField', page: 0, id: 'lf', field: { layers: [dust] } },
    ]).doc
    expect(
      refused(keyed, {
        op: 'keyLightField',
        id: 'lf',
        path: 'layers.0.curl',
        keys: [{ at: 0, value: 1 }],
      })?.error,
    ).toMatch(/not a number of this light field/)
  })

  it('setLightField replaces the fields given, merges the camera and drops keys of a gone layer', () => {
    const { doc } = run(video(), [
      {
        op: 'addLightField',
        page: 0,
        id: 'lf',
        field: {
          layers: [{ kind: 'strands' }, { kind: 'dust', shape: 'shell' }],
          camera: { z: 1200, fov: 50 },
          exposure: 2,
          keys: {
            'layers.0.reveal': [
              { at: 0, value: 0 },
              { at: 1500, value: 1 },
            ],
            'layers.1.twinkle': [{ at: 0, value: 1 }],
          },
        },
      },
      {
        op: 'setLightField',
        id: 'lf',
        field: {
          camera: { z: 900, fov: null },
          exposure: null,
          layers: [{ kind: 'strands', amp: 100 }],
        },
      },
    ])
    expect(fieldOf(doc).field).toEqual({
      layers: [{ kind: 'strands', amp: 100 }],
      camera: { z: 900 },
      keys: {
        'layers.0.reveal': [
          { at: 0, value: 0 },
          { at: 1500, value: 1 },
        ],
      },
    })
    const shape = structuredClone(doc)
    shape.pages[0]!.elements.push(Object.assign(createShape(), { id: 'box' }))
    expect(refused(shape, { op: 'setLightField', id: 'box', field: { bloom: 1 } })?.error).toMatch(
      /is a shape, not a light field/,
    )
  })

  it('keyLightField refuses an unknown path and clamps values', () => {
    const { doc } = run(video(), [
      { op: 'addLightField', page: 0, id: 'lf', field: RIBBON },
      {
        op: 'keyLightField',
        id: 'lf',
        path: 'layers.0.reveal',
        keys: [
          { at: 1500, value: 3, ease: 'reveal' },
          { at: 0, value: -1 },
        ],
      },
      {
        op: 'keyLightField',
        id: 'lf',
        path: 'camera.z',
        keys: [
          { at: 0, value: 1400 },
          { at: 2000, value: -300, ease: 'leave' },
        ],
      },
    ])
    expect(fieldOf(doc).field.keys).toEqual({
      'layers.0.reveal': [
        { at: 0, value: 0 },
        { at: 1500, value: 1, ease: 'reveal' },
      ],
      'camera.z': [
        { at: 0, value: 1400 },
        { at: 2000, value: -300, ease: 'leave' },
      ],
    })
    const unknown = refused(doc, {
      op: 'keyLightField',
      id: 'lf',
      path: 'layers.0.revael',
      keys: [{ at: 0, value: 1 }],
    })
    expect(unknown?.error).toMatch(/not a number of this light field/)
    expect(unknown?.did_you_mean).toBe('layers.0.reveal')
    // a layer it does not have, a whole number, a bad easing, more than 64 keys
    for (const op of [
      { path: 'layers.3.amp', keys: [{ at: 0, value: 1 }] },
      { path: 'layers.0.count', keys: [{ at: 0, value: 1 }] },
      { path: 'bloom', keys: [{ at: 0, value: 1, ease: 'bouncy-ish' }] },
      { path: 'bloom', keys: Array.from({ length: 65 }, (_, i) => ({ at: i, value: 1 })) },
    ])
      expect(refused(doc, { op: 'keyLightField', id: 'lf', ...op }), op.path).not.toBeNull()
    // null removes that number's keys
    const removed = run(doc, [{ op: 'keyLightField', id: 'lf', path: 'camera.z', keys: null }]).doc
    expect(Object.keys(fieldOf(removed).field.keys ?? {})).toEqual(['layers.0.reveal'])
  })

  it('the light field ops are in the video catalog with their ranges from the table', () => {
    const ops = designOpCatalogBody().ops
    const add = ops.find((o) => o.op === 'addLightField')
    expect(add).toBeDefined()
    expect(ops.some((o) => o.op === 'setLightField')).toBe(true)
    expect(ops.some((o) => o.op === 'keyLightField')).toBe(true)
    const layer = (
      add!.schema as {
        properties: {
          field: {
            properties: { layers: { items: { properties: Record<string, { maximum?: number }> } } }
          }
        }
      }
    ).properties.field.properties.layers.items.properties
    expect(layer.reveal?.maximum).toBe(1)
    expect(layer.count?.maximum).toBe(30000)
  })
})

describe('a film with a light field in the design check', () => {
  it('a video with a full-scene light field and a title passes the design check without new errors', () => {
    const title = Object.assign(
      createText({
        text: 'Into the light',
        x: 360,
        y: 440,
        width: 1200,
        height: 200,
        fontSize: 120,
        color: '#ffffff',
      }),
      { id: 'title', time: { start: 1500 } },
    )
    const plain = video()
    plain.pages[0]!.elements = [title]
    const lit = run(plain, [
      {
        op: 'addLightField',
        page: 0,
        id: 'lf',
        index: 0,
        field: {
          ...RIBBON,
          keys: {
            'layers.0.reveal': [
              { at: 0, value: 0 },
              { at: 1500, value: 1 },
            ],
          },
        },
      },
    ]).doc
    const errors = (doc: ArtboardDocument) => checkDesign(doc).errors
    expect(errors(lit)).toEqual(errors(plain))
    const critic = (doc: ArtboardDocument) =>
      critiqueDesign(doc, { layouter: estimateLayouter, estimate: true }).map(
        (i) => `${i.severity} ${i.check}`,
      )
    const found = critiqueDesign(lit, { layouter: estimateLayouter, estimate: true })
    // nothing about the light field itself, and no new error or warning
    expect(found.filter((i) => JSON.stringify(i).includes('"lf"'))).toEqual([])
    expect(critic(lit).filter((c) => !c.startsWith('info'))).toEqual(
      critic(plain).filter((c) => !c.startsWith('info')),
    )
    // the motion check counts the light field as moving: no new still stretch
    const fails = (doc: ArtboardDocument) =>
      motionCheck(doc).findings.filter((f) => f.check === 'still').length
    expect(fails(plain)).toBeGreaterThan(0)
    expect(fails(lit)).toBe(0)
  })
})
