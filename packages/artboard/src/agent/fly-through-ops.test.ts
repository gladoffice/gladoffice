// SPDX-License-Identifier: Apache-2.0
// The fly-through's ops (docs/spec/fly-through.md, 6).
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import type { ArtboardDocument } from '../types'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { glbBounds } from '@gladoffice/scene3d-core/embed'
import { serializeDoc } from '../export/gladoffice-file'
import { layerAssetIds, layerPreset } from '../fly-through/layers/presets'
import { findCity } from '../fly-through/space/cities'
import { OBJECT_SIZE } from '../fly-through/space/motion'
import { findPlace, searchPlaces } from '../fly-through/space/places'
import { editor } from '../store/editorStore.svelte'
import type {
  CanvasFlyThrough,
  FixedFlyThrough,
  SpaceFlyThrough,
  StripFlyThrough,
} from '../types-fly-through'
import { createDocument, createPage, createShape } from '../utils/factory'
import {
  applyDesignOps,
  applyDesignOpsInPlace,
  describeDesign,
  designGuideTopics,
  designOpCatalogBody,
} from './design-ops'
import {
  dropFlyThroughOps,
  prepareFlyThroughPresets,
  registerFlyThroughOps,
} from './fly-through-ops'
import { createLazyArtboardAgentSurface } from './lazy'
import { createArtboardAgentSurface } from './surface'
import { chooseTheme } from '../fly-through/strip/choose'
import { stripTheme, themeAssetIds } from '../fly-through/strip/themes'

/** every library asset, as the tests read it */
const LIBRARY_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
const readLibrary = async () => LIBRARY_SVG
// the in-app agent reads the library through the platformer panel's reader
vi.mock('../components/fly-through/strip/library', () => ({
  readAsset: async () =>
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>',
}))

/** the ops applied with the SVG library at hand, as the CLI and the app apply them */
async function withLibrary(doc: ArtboardDocument, ops: Record<string, unknown>[]) {
  const flyThroughPresets = await prepareFlyThroughPresets(ops, readLibrary)
  return applyDesignOps(doc, ops, flyThroughPresets ? { flyThroughPresets } : {})
}

beforeAll(() => registerFlyThroughOps())
afterAll(() => dropFlyThroughOps())

function deck() {
  const doc = createDocument({ name: 'Deck', width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages = [
    { ...createPage(), id: 's1' },
    { ...createPage(), id: 's2' },
  ]
  return doc
}

const value = <T>(reply: Reply<T>): T => {
  if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
  return reply.value
}

function deckAgent() {
  editor.loadDoc(deck())
  const agent = createArtboardAgentSurface()
  const call = async (id: string, name: string, input: Record<string, unknown>) => {
    await agent.inspect({})
    value(await agent.beginRun({ runId: id, attachmentIds: [] }))
    const result = value(await agent.execute({ runId: id, call: { id, name, input } }))
    value(await agent.endRun({ runId: id }))
    return result
  }
  const edit = async (id: string, op: Record<string, unknown>) => {
    const result = await call(id, 'design_apply', { ops: [op] })
    expect(result.isError, result.output).toBeFalsy()
    return editor.documentNow.flyThrough as SpaceFlyThrough
  }
  return { agent, call, edit }
}

describe('fly-through ops', () => {
  it('a document that names no kind but reads as a deck takes the fly-through ops', async () => {
    const op = { op: 'setFlyThrough', kind: 'strip', theme: 'meadow' }
    const unnamed = deck()
    delete unnamed.kind
    const applied = { doc: { flyThrough: { kind: 'strip' } } }
    expect(await withLibrary(unnamed, [op])).toMatchObject(applied)
    // the in-app agent, which loads the ops only for a document that takes them
    dropFlyThroughOps()
    try {
      editor.loadDoc(unnamed)
      const agent = createLazyArtboardAgentSurface()
      await agent.inspect({})
      value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
      const input = { ops: [op] }
      const result = value(
        await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input } }),
      )
      expect(result.isError, result.output).toBeFalsy()
      value(await agent.endRun({ runId: 'r' }))
      agent.dispose()
    } finally {
      registerFlyThroughOps()
    }
  })

  it('fly-through ops set the fly-through, its stops and items and undo as one step', async () => {
    editor.loadDoc(deck())
    const before = serializeDoc(editor.doc)
    const agent = createArtboardAgentSurface()
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [
      { op: 'setFlyThrough', kind: 'strip', theme: 'meadow', ground: 0.8 },
      { op: 'setFlyThroughStop', stop: 's2', gap: 2400, duration: 2000, ease: 'settle' },
      { op: 'addFlyThroughItem', stop: 's2', dx: 600, role: 'coin', y: 160, id: 'c1' },
      { op: 'addFlyThroughItem', stop: 's2', dx: 900, role: 'block', id: 'b1' },
      { op: 'setFlyThroughItem', id: 'c1', dx: 700, y: null },
      { op: 'removeFlyThroughItem', id: 'b1' },
    ]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    value(await agent.endRun({ runId: 'r' }))
    const flyThrough = editor.documentNow.flyThrough as StripFlyThrough
    expect(flyThrough).toMatchObject({ kind: 'strip', theme: 'meadow', ground: 0.8 })
    expect(flyThrough.stops).toEqual({ s2: { gap: 2400, duration: 2000, ease: 'settle' } })
    expect(flyThrough.items).toEqual([{ id: 'c1', stop: 's2', dx: 700, role: 'coin' }])
    // design read shows the fly-through by stop
    expect(describeDesign(editor.documentNow)).toMatchObject({
      flyThrough: {
        kind: 'strip',
        theme: 'meadow',
        stops: [{ stop: 's1' }, { stop: 's2', gap: 2400, items: [{ id: 'c1' }] }],
      },
    })
    value(await agent.undoRun({ runId: 'r' }))
    expect(serializeDoc(editor.documentNow)).toBe(before)
    agent.dispose()
  })

  it('setFlyThrough sets layers and a preset in one undo step', async () => {
    editor.loadDoc(deck())
    const before = serializeDoc(editor.doc)
    const preset = layerPreset('snow-mountains')!
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
    const edit = async (ops: unknown[]) => {
      const flyThroughPresets = await prepareFlyThroughPresets(ops, async () => svg)
      editor.mapDocument((draft) => {
        const result = applyDesignOpsInPlace(draft, ops, { flyThroughPresets })
        if ('failure' in result) throw new Error(result.failure.error)
      })
    }
    const layers = {
      op: 'setFlyThrough',
      kind: 'canvas',
      layers: [{ colors: ['#112233'], depth: 5, repeat: 'none', align: 'top' }],
    }
    await edit([layers])
    expect(editor.documentNow.flyThrough?.layers).toEqual([
      { colors: ['#112233'], depth: 2, repeat: 'none', align: 'top' },
    ])
    expect(describeDesign(editor.documentNow)).toMatchObject({
      flyThrough: { layers: [{ kind: 'gradient', depth: 2, repeat: 'none', align: 'top' }] },
    })
    expect(editor.past).toHaveLength(1)
    editor.undo()
    expect(serializeDoc(editor.documentNow)).toBe(before)

    await edit([layers, { op: 'setFlyThrough', kind: 'canvas', preset: preset.id }])
    expect(editor.documentNow.flyThrough?.layers).toEqual(preset.layers)
    expect(Object.keys(editor.documentNow.flyThrough!.assets!)).toEqual(
      layerAssetIds(preset.layers),
    )
    expect(describeDesign(editor.documentNow)).toMatchObject({
      flyThrough: {
        layers: [
          { kind: 'gradient', depth: 0, repeat: 'x', align: 'bottom' },
          { kind: 'svg', depth: 0.2, repeat: 'x', align: 'bottom' },
          { kind: 'svg', depth: 0.5, repeat: 'x', align: 'bottom' },
          { kind: 'svg', depth: 1.3, repeat: 'x', align: 'bottom' },
        ],
      },
    })
    expect(editor.past).toHaveLength(1)

    const cleared = applyDesignOps(editor.documentNow, [
      { op: 'setFlyThrough', kind: 'canvas', layers: null },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.flyThrough).toEqual({ kind: 'canvas' })
    editor.undo()
    expect(serializeDoc(editor.documentNow)).toBe(before)
  })

  it('setFlyThrough refuses a layer that does not fit a road or a 3D model', async () => {
    const sky = { colors: ['#03050f', '#1a2150'], depth: 0 }
    const hills = { colors: ['#00ff00'], depth: 0.5 }
    const road = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'road', theme: 'neon', layers: [sky, hills] },
    ])
    expect('failure' in road && road.failure.error).toMatch(/sky/)
    const ok = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'road', theme: 'neon', layers: [sky] },
    ])
    if ('failure' in ok) throw new Error(ok.failure.error)
    expect(ok.doc.flyThrough?.layers).toEqual([sky])
    // a landscape preset brings cut-out ground
    const ops = [{ op: 'setFlyThrough', kind: 'road', theme: 'neon', preset: 'meadow' }]
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
    const flyThroughPresets = await prepareFlyThroughPresets(ops, async () => svg)
    const preset = applyDesignOpsInPlace(deck(), ops, { flyThroughPresets })
    expect('failure' in preset && preset.failure.error).toMatch(/sky/)
    // a 3D model takes a standing ground, not a moving layer
    const ground = { colors: ['#777777'], depth: 0 }
    const model = (layers: unknown[]) =>
      applyDesignOps(deck(), [
        {
          op: 'setFlyThrough',
          kind: 'model',
          src: bytesToDataUrl(
            readFileSync(
              new URL(
                '../../../../e2e/fixtures/conversion-matrix/viewers/cube.glb',
                import.meta.url,
              ),
            ),
            'model/gltf-binary',
          ),
          layers,
        },
      ])
    const stands = model([sky, ground])
    if ('failure' in stands) throw new Error(stands.failure.error)
    expect(stands.doc.flyThrough?.layers).toEqual([sky, ground])
    const moves = model([sky, hills])
    expect('failure' in moves && moves.failure.error).toMatch(/standing/)
    // the same layers are fine on a 2D canvas
    const canvas = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'canvas', layers: [sky, hills] },
    ])
    expect('failure' in canvas).toBe(false)
  })

  it('setFlyThrough takes the lunar preset on a 3D model, whose layers all stand, and refuses it on a road', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
    const cube = bytesToDataUrl(
      readFileSync(
        new URL('../../../../e2e/fixtures/conversion-matrix/viewers/cube.glb', import.meta.url),
      ),
      'model/gltf-binary',
    )
    const apply = async (flyThrough: object) => {
      const ops = [{ op: 'setFlyThrough', preset: 'lunar', ...flyThrough }]
      const flyThroughPresets = await prepareFlyThroughPresets(ops, async () => svg)
      const doc = deck()
      return { doc, result: applyDesignOpsInPlace(doc, ops, { flyThroughPresets }) }
    }
    const lunar = layerPreset('lunar')!
    const model = await apply({ kind: 'model', src: cube })
    if ('failure' in model.result) throw new Error(model.result.failure.error)
    expect(model.doc.flyThrough?.layers).toEqual(lunar.layers)
    expect(Object.keys(model.doc.flyThrough?.assets ?? {})).toEqual(
      expect.arrayContaining(layerAssetIds(lunar.layers)),
    )
    for (const kind of ['canvas', 'fixed', 'space'])
      expect('failure' in (await apply({ kind })).result, kind).toBe(false)
    const road = (await apply({ kind: 'road', theme: 'neon' })).result
    expect('failure' in road && road.failure.error).toMatch(/sky/)
  })

  it('setFlyThrough with a new strip theme copies its SVGs', async () => {
    const ops = [{ op: 'setFlyThrough', kind: 'strip', theme: 'track', preset: 'platformer-track' }]
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
    const flyThroughPresets = await prepareFlyThroughPresets(ops, async () => svg)
    const doc = deck()
    const result = applyDesignOpsInPlace(doc, ops, { flyThroughPresets })
    if ('failure' in result) throw new Error(result.failure.error)
    const flyThrough = doc.flyThrough as StripFlyThrough
    expect(flyThrough.theme).toBe('track')
    expect(flyThrough.assets?.['buildings-stadium-layer-back-flat-cut']).toBe(svg)
    expect(flyThrough.assets?.['buildings-stadium-layer-mid-flat-cut']).toBe(svg)
  })

  for (const [theme, background, foreground] of [
    ['pool', 'buildings-lane-ropes-layer-mid', 'nature-pool-surface-layer-front'],
    ['surf-sea', 'nature-open-water-swells-layer-mid', 'nature-breaking-wave-layer-front'],
  ] as const)
    it(`setFlyThrough with the ${theme} theme copies its SVGs`, async () => {
      const ops = [{ op: 'setFlyThrough', kind: 'strip', theme, preset: `platformer-${theme}` }]
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
      const flyThroughPresets = await prepareFlyThroughPresets(ops, async () => svg)
      const doc = deck()
      const result = applyDesignOpsInPlace(doc, ops, { flyThroughPresets })
      if ('failure' in result) throw new Error(result.failure.error)
      const flyThrough = doc.flyThrough as StripFlyThrough
      expect(flyThrough.theme).toBe(theme)
      expect(flyThrough.assets?.[`${background}-rounded-cartoon`]).toBe(svg)
      expect(flyThrough.assets?.[`${foreground}-rounded-cartoon`]).toBe(svg)
    })

  it("setFlyThrough with a strip theme copies the theme's pieces, layers and hero as the theme picker does", async () => {
    const out = await withLibrary(deck(), [{ op: 'setFlyThrough', kind: 'strip', theme: 'meadow' }])
    if ('failure' in out) throw new Error(out.failure.error)
    const made = out.doc.flyThrough as StripFlyThrough
    const picked = await chooseTheme(undefined, 'meadow', readLibrary)
    expect(made.hero).toEqual(picked.hero)
    expect(made.hero?.asset).toBe(stripTheme('meadow').hero)
    expect(made.layers).toEqual(picked.layers)
    expect(made.scale).toBe(picked.scale)
    expect(Object.keys(made.assets ?? {}).sort()).toEqual(Object.keys(picked.assets ?? {}).sort())
    for (const id of themeAssetIds(stripTheme('meadow')))
      expect(made.assets?.[id], id).toBeDefined()
    // the same theme again keeps the layers the author changed; another theme is chosen anew
    const kept = await withLibrary(out.doc, [
      { op: 'setFlyThrough', kind: 'strip', layers: [{ colors: ['#123456'] }] },
      { op: 'setFlyThrough', kind: 'strip', theme: 'meadow', ground: 0.7 },
    ])
    if ('failure' in kept) throw new Error(kept.failure.error)
    expect(kept.doc.flyThrough?.layers).toEqual([{ colors: ['#123456'] }])
    const park = await withLibrary(kept.doc, [
      { op: 'setFlyThrough', kind: 'strip', theme: 'park' },
    ])
    if ('failure' in park) throw new Error(park.failure.error)
    expect((park.doc.flyThrough as StripFlyThrough).hero?.asset).toBe(stripTheme('park').hero)
    // without the library a new theme is refused
    const bare = applyDesignOps(deck(), [{ op: 'setFlyThrough', kind: 'strip', theme: 'meadow' }])
    expect('failure' in bare && bare.failure.error).toMatch(/theme: load the SVG library/)
  })

  it('setFlyThrough refuses to replace an unknown fly-through and removes it with kind null', () => {
    const doc = { ...deck(), unknownFlyThrough: { kind: 'future-space', stops: {} } }
    const out = applyDesignOps(doc, [{ op: 'setFlyThrough', kind: 'strip', theme: 'meadow' }])
    expect('failure' in out && out.failure.error).toMatch(/newer GladOffice/)
    expect(doc.unknownFlyThrough).toBeDefined()
    expect(doc.flyThrough).toBeUndefined()
    const removed = applyDesignOps(doc, [{ op: 'setFlyThrough', kind: null }])
    if ('failure' in removed) throw new Error(removed.failure.error)
    expect(removed.doc.unknownFlyThrough).toBeUndefined()
  })

  it("the fly-through ops set a stop's rise and a road's foreground", () => {
    const out = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'road', theme: 'snow', foreground: 'skis' },
      { op: 'setFlyThroughStop', stop: 's2', bend: 0.5, rise: -3000 },
      { op: 'setFlyThrough', kind: 'road', theme: 'circuit' },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(out.doc.flyThrough).toEqual({
      kind: 'road',
      theme: 'circuit',
      foreground: 'skis',
      stops: { s2: { bend: 0.5, rise: -3000 } },
    })

    const cleared = applyDesignOps(out.doc, [
      { op: 'setFlyThrough', kind: 'road', foreground: null },
      { op: 'setFlyThroughStop', stop: 's2', rise: null },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.flyThrough).toEqual({
      kind: 'road',
      theme: 'circuit',
      foreground: null,
      stops: { s2: { bend: 0.5 } },
    })
    for (const rise of [-3001, 3001])
      expect(
        applyDesignOps(out.doc, [{ op: 'setFlyThroughStop', stop: 's2', rise }]),
      ).toHaveProperty('failure')
    expect(
      applyDesignOps(out.doc, [{ op: 'setFlyThrough', kind: 'road', foreground: 'bike' }]),
    ).toHaveProperty('failure')
  })

  it('space ops set boards, views and the environment, one undo step each', async () => {
    const { agent, call, edit } = deckAgent()

    const initial = await edit('add', { op: 'setFlyThrough', kind: 'space' })
    expect(initial).toEqual({ kind: 'space', environment: { theme: 'night' } })

    const board = { at: [200, 300, -3500], turn: [0, 35, 0], scale: 0.8 }
    const view = { eye: [800, 350, -2300], target: board.at, fov: 45, roll: 10 }
    const placed = await edit('place', {
      op: 'setFlyThroughStop',
      stop: 's2',
      board,
      shape: 'circle',
      view,
      duration: 2100,
    })
    const field = { layers: [{ kind: 'dust' }] }
    const styled = await edit('style', {
      op: 'setFlyThrough',
      kind: 'space',
      show: 'fade',
      environment: { theme: 'neon', field },
      theme: 'sunset',
    })
    const read = await call('read', 'design_read', {})
    expect(read.isError, read.output).toBeFalsy()
    expect(JSON.parse(read.output)).toMatchObject({
      flyThrough: {
        kind: 'space',
        show: 'fade',
        environment: { theme: 'sunset', field },
        stops: [{ stop: 's1' }, { stop: 's2', board, shape: 'circle', view, duration: 2100 }],
      },
    })

    const invalid = await call('invalid', 'design_apply', {
      ops: [{ op: 'setFlyThroughStop', stop: 's2', view: { ...view, fov: 101 } }],
    })
    expect(invalid.isError).toBe(true)
    expect(invalid.output).toMatch(/view\.fov: .*100/)

    const cleared = await edit('clear', {
      op: 'setFlyThroughStop',
      stop: 's2',
      board: null,
      shape: null,
      view: null,
    })
    expect(cleared.stops).toEqual({ s2: { duration: 2100 } })
    for (const previous of [styled, placed, initial, undefined]) {
      editor.undo()
      expect(editor.documentNow.flyThrough).toEqual(previous)
    }
    expect(editor.past).toEqual([])
    agent.dispose()
  })

  it('space ops add objects and pose them per stop, one undo step each', async () => {
    const { agent, call, edit } = deckAgent()
    const bytes = readFileSync(
      new URL('../../../../e2e/fixtures/conversion-matrix/viewers/cube.glb', import.meta.url),
    )
    const src = bytesToDataUrl(bytes, 'model/gltf-binary')
    const pose = { at: [0, 0, -6000], scale: 4 }
    const next = { at: [250, 60, -8000], turn: [0, 35, 0] }
    const initial = await edit('flyThrough', { op: 'setFlyThrough', kind: 'space' })
    const earth = await edit('earth', {
      op: 'addFlyThroughItem',
      id: 'earth',
      object: { body: 'earth', pose },
    })
    const model = await edit('model', {
      op: 'addFlyThroughItem',
      id: 'cube',
      object: { src, name: 'Cube', pose: next },
    })
    expect(model.objects?.[1]).toEqual({
      id: 'cube',
      src,
      bounds: glbBounds(bytes),
      name: 'Cube',
      pose: next,
    })
    const base = await edit('base', {
      op: 'setFlyThroughItem',
      id: 'earth',
      pose: { ...pose, scale: 5 },
      name: 'Earth',
      spin: 15,
    })
    const motion = await edit('motion', {
      op: 'setFlyThroughItem',
      id: 'earth',
      stop: 's2',
      motion: 'spin',
    })
    expect(motion.objects?.[0]?.poses).toEqual({ s2: { ...pose, scale: 5, motion: 'spin' } })
    const placed = await edit('place', {
      op: 'setFlyThroughItem',
      id: 'earth',
      stop: 's2',
      pose: next,
    })
    const read = await call('read', 'design_read', {})
    expect(read.isError, read.output).toBeFalsy()
    expect(read.output).not.toContain(src)
    expect(JSON.parse(read.output)).toMatchObject({
      flyThrough: {
        objects: [
          {
            id: 'earth',
            body: 'earth',
            name: 'Earth',
            spin: 15,
            pose: { ...pose, scale: 5 },
            poses: { s2: { ...next, motion: 'spin' } },
          },
          { id: 'cube', name: 'Cube', pose: next, src: expect.stringMatching(/\b1 KB\b/) },
        ],
      },
    })
    const straight = await edit('straight', {
      op: 'setFlyThroughItem',
      id: 'earth',
      stop: 's2',
      motion: null,
    })
    expect(straight.objects?.[0]?.poses).toEqual({ s2: next })
    const cleared = await edit('clear', {
      op: 'setFlyThroughItem',
      id: 'earth',
      stop: 's2',
      pose: null,
    })
    expect(cleared.objects?.[0]?.poses).toBeUndefined()
    const removed = await edit('remove', { op: 'removeFlyThroughItem', id: 'cube' })
    expect(removed.objects?.map(({ id }) => id)).toEqual(['earth'])
    for (const previous of [
      cleared,
      straight,
      placed,
      motion,
      base,
      model,
      earth,
      initial,
      undefined,
    ]) {
      editor.undo()
      expect(editor.documentNow.flyThrough).toEqual(previous)
    }
    expect(editor.past).toEqual([])
    agent.dispose()
  })

  it('a city stop sets the globe from the city table, an unknown city suggests others', () => {
    const city = findCity('Paris')!
    const result = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'space' },
      { op: 'setFlyThroughStop', stop: 's2', city: 'paris' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(describeDesign(result.doc)).toMatchObject({
      flyThrough: { stops: [{ stop: 's1' }, { stop: 's2', globe: city }] },
    })
    const globe = { lat: -18, lon: 42, alt: 900, name: 'Island' }
    const custom = applyDesignOps(result.doc, [{ op: 'setFlyThroughStop', stop: 's2', globe }])
    if ('failure' in custom) throw new Error(custom.failure.error)
    expect(custom.doc.flyThrough?.stops?.s2?.globe).toEqual(globe)
    const cleared = applyDesignOps(custom.doc, [
      { op: 'setFlyThroughStop', stop: 's2', globe: null },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.flyThrough?.stops?.s2?.globe).toBeUndefined()

    const ambiguous = applyDesignOps(result.doc, [
      { op: 'setFlyThroughStop', stop: 's2', city: 'San' },
    ])
    expect(ambiguous).toMatchObject({
      failure: {
        error: expect.stringContaining(
          searchPlaces('San', 3)
            .map((c) => c.name)
            .join(', '),
        ),
      },
    })
    const typo = applyDesignOps(result.doc, [
      { op: 'setFlyThroughStop', stop: 's2', city: 'Pariss' },
    ])
    expect(typo).toMatchObject({ failure: { error: expect.stringContaining('Paris, ') } })
    const mixed = applyDesignOps(result.doc, [
      { op: 'setFlyThroughStop', stop: 's2', city: 'Paris', globe },
    ])
    expect(mixed).toMatchObject({ failure: { error: expect.stringMatching(/city.*globe/) } })
  })

  it('the city op takes a country and writes its altitude', () => {
    const result = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'space' },
      { op: 'addFlyThroughItem', object: { body: 'earth', pose: { at: [0, 0, -6000], scale: 4 } } },
      { op: 'setFlyThroughStop', stop: 's2', city: 'japan' },
      { op: 'setFlyThroughStop', stop: 's1', city: 'Pacific' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const japan = findPlace('Japan')!
    const radius = (OBJECT_SIZE / 2) * 4
    expect(result.doc.flyThrough?.stops?.s2?.globe).toEqual({
      lat: japan.lat,
      lon: japan.lon,
      alt: japan.alt! * radius,
      name: 'Japan',
    })
    expect(result.doc.flyThrough?.stops?.s1?.globe).toMatchObject({ name: 'Pacific Ocean' })
    // a city keeps the default altitude
    const paris = applyDesignOps(result.doc, [
      { op: 'setFlyThroughStop', stop: 's2', city: 'Paris' },
    ])
    if ('failure' in paris) throw new Error(paris.failure.error)
    expect(paris.doc.flyThrough?.stops?.s2?.globe?.alt).toBeUndefined()
  })

  it('the environment op writes sky, stars, fog, clouds and light', () => {
    const environment = {
      sky: 'space',
      stars: 0.6,
      fog: { near: 50, far: 12000, color: '#182533' },
      clouds: [{ kind: 'particles', count: 200, spread: [20, 30, 40], at: [0, 50, -90] }],
      light: { sun: [1, 2, 3], intensity: 2 },
    }
    const result = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'space', environment, follow: 12 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(describeDesign(result.doc)).toMatchObject({ flyThrough: { environment, follow: 12 } })
    const cleared = applyDesignOps(result.doc, [
      { op: 'setFlyThrough', kind: 'space', environment: { ...environment, fog: null } },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.flyThrough).toMatchObject({
      environment: { ...environment, fog: null },
      follow: 12,
    })

    for (const patch of [
      { stars: 1.01 },
      { fog: { near: 50, far: 10 } },
      { clouds: Array.from({ length: 9 }, () => ({ kind: 'puffs' })) },
      { light: { intensity: 11 } },
    ]) {
      expect(
        applyDesignOps(result.doc, [{ op: 'setFlyThrough', kind: 'space', environment: patch }]),
      ).toHaveProperty('failure')
    }
    expect(
      applyDesignOps(result.doc, [{ op: 'setFlyThrough', kind: 'space', follow: 31 }]),
    ).toHaveProperty('failure')
  })

  it('the ops refuse what the fly-through cannot hold', () => {
    const fail =
      (ops: Record<string, unknown>[], doc = deck()) =>
      () => {
        const out = applyDesignOps(doc, ops)
        if ('failure' in out) throw new Error(out.failure.error)
      }
    expect(fail([{ op: 'setFlyThroughStop', stop: 's1', gap: 10 }])).toThrow(/no fly-through/)
    expect(fail([{ op: 'setFlyThrough', kind: 'strip' }])).toThrow(/theme/)
    expect(fail([{ op: 'setFlyThrough', kind: 'model', src: 'https://x/y.glb' }])).toThrow(/GLB/)
    expect(
      fail([
        { op: 'setFlyThrough', kind: 'road', theme: 'neon' },
        { op: 'addFlyThroughItem', stop: 's1', dx: 0, role: 'coin' },
      ]),
    ).toThrow(/platformer/)
    expect(
      fail([
        { op: 'setFlyThrough', kind: 'road', theme: 'neon' },
        { op: 'setFlyThroughStop', stop: 'nope', bend: 0.5 },
      ]),
    ).toThrow(/no stop/)
    // a design takes none of them
    const design = { ...deck(), kind: 'design' as const }
    expect(fail([{ op: 'setFlyThrough', kind: 'road', theme: 'neon' }], design)).toThrow()
  })

  it('fly-through ops accept a video', async () => {
    const video = { ...deck(), kind: 'video' as const }
    const out = await withLibrary(video, [
      { op: 'setFlyThrough', kind: 'strip', theme: 'meadow' },
      { op: 'setFlyThroughStop', stop: 's2', duration: 900 },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const doc = out.doc
    expect(doc.flyThrough).toMatchObject({ kind: 'strip', stops: { s2: { duration: 900 } } })
    expect(describeDesign(doc)).toMatchObject({ flyThrough: { kind: 'strip' } })
  })

  it("a website page's fly-through takes its sections as the stops", () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 900 })
    site.kind = 'site'
    site.pages[0]!.elements = [{ ...createShape(), id: 'hero', role: 'section' as const }]
    const out = applyDesignOps(site, [
      { op: 'setFlyThrough', kind: 'road', theme: 'neon', page: 0 },
      { op: 'setFlyThroughStop', stop: 'hero', bend: -0.4, page: 0 },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(out.doc.pages[0]!.flyThrough).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { hero: { bend: -0.4 } },
    })
  })

  it('fly-through ops place a canvas: boards, decorations and depth', async () => {
    const out = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'canvas', plane: '#102030', depth: { tilt: 12 } },
      {
        op: 'setFlyThroughStop',
        stop: 's2',
        board: { x: 3000, y: 400, rotation: -8, scale: 1.5, shape: 'rect' },
      },
      { op: 'setFlyThroughStop', stop: 's1', duration: 2000 },
      {
        op: 'addFlyThroughItem',
        element: { type: 'shape', x: 100, y: 200, width: 300, height: 300, fill: '#ff0000' },
        lift: 120,
        id: 'dec',
      },
      { op: 'setFlyThroughItem', id: 'dec', element: { x: 150 }, lift: null },
      {
        op: 'addFlyThroughItem',
        element: { type: 'text', text: 'Hi', x: 0, y: 0, width: 200, height: 80 },
        id: 'gone',
      },
      { op: 'removeFlyThroughItem', id: 'gone' },
      { op: 'setFlyThrough', kind: 'canvas', tiltAtRest: true },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const flyThrough = out.doc.flyThrough as CanvasFlyThrough
    expect(flyThrough).toMatchObject({
      kind: 'canvas',
      plane: '#102030',
      depth: { tilt: 12 },
      tiltAtRest: true,
      boards: { s2: { x: 3000, y: 400, rotation: -8, scale: 1.5, shape: 'rect' } },
      stops: { s1: { duration: 2000 } },
    })
    expect(flyThrough.decorations).toHaveLength(1)
    expect(flyThrough.decorations![0]!.element).toMatchObject({ id: 'dec', type: 'shape', x: 150 })
    expect(flyThrough.decorations![0]!.lift).toBeUndefined()
    const cleared = applyDesignOps(out.doc, [{ op: 'setFlyThroughStop', stop: 's2', board: null }])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect((cleared.doc.flyThrough as CanvasFlyThrough).boards).toBeUndefined()
    // a platformer's item needs its stop, dx and role; a canvas decoration its element
    const strip = await withLibrary(deck(), [
      { op: 'setFlyThrough', kind: 'strip', theme: 'meadow' },
      { op: 'addFlyThroughItem', element: { type: 'shape', x: 0, y: 0, width: 1, height: 1 } },
    ])
    expect('failure' in strip && strip.failure.error).toMatch(/stop, dx and role/)
    const bare = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'canvas' },
      { op: 'addFlyThroughItem', stop: 's1', dx: 0, role: 'coin' },
    ])
    expect('failure' in bare && bare.failure.error).toMatch(/element/)
  })

  it('fixed camera ops add an object, key its state at a stop and clear it', () => {
    const out = applyDesignOps(deck(), [
      { op: 'setFlyThrough', kind: 'fixed', backdrop: '#102030' },
      {
        op: 'addFlyThroughItem',
        element: { type: 'shape', x: 100, y: 200, width: 300, height: 300, fill: '#ffcc00' },
        id: 'sun',
      },
      { op: 'setFlyThroughItem', id: 'sun', stop: 's2', state: { x: 600, fill: '#000000' } },
      { op: 'setFlyThroughItem', id: 'sun', stop: 's1', state: { opacity: 0.5 } },
      { op: 'setFlyThroughItem', id: 'sun', stop: 's1', state: null },
      { op: 'setFlyThroughItem', id: 'sun', element: { name: 'Sun' } },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const flyThrough = out.doc.flyThrough as FixedFlyThrough
    expect(flyThrough.backdrop).toBe('#102030')
    expect(flyThrough.objects).toHaveLength(1)
    expect(flyThrough.objects![0]!.element).toMatchObject({ id: 'sun', name: 'Sun', x: 100 })
    expect(flyThrough.objects![0]!.states).toEqual({ s2: { x: 600, fill: '#000000' } })
    const read = describeDesign(out.doc) as unknown as { flyThrough: { objects: unknown[] } }
    expect(read.flyThrough.objects).toEqual([
      {
        id: 'sun',
        type: 'shape',
        name: 'Sun',
        box: [100, 200, 300, 300],
        states: { s2: { x: 600, fill: '#000000' } },
      },
    ])
    const bad = applyDesignOps(out.doc, [
      { op: 'setFlyThroughItem', id: 'sun', stop: 'nope', state: { x: 1 } },
    ])
    expect('failure' in bad && bad.failure.error).toMatch(/no stop/)
    const gone = applyDesignOps(out.doc, [{ op: 'removeFlyThroughItem', id: 'sun' }])
    if ('failure' in gone) throw new Error(gone.failure.error)
    expect((gone.doc.flyThrough as FixedFlyThrough).objects).toBeUndefined()
  })

  it('arrangeBoards aligns, distributes and circles the boards in one undo step', async () => {
    const doc = deck()
    doc.pages.push({ ...createPage(), id: 's3' })
    const flyThrough: CanvasFlyThrough = {
      kind: 'canvas',
      boards: { s1: { x: 0, y: 0 }, s2: { x: 2000, y: 100 }, s3: { x: 8000, y: 0 } },
    }
    doc.flyThrough = flyThrough
    editor.loadDoc(doc)
    const agent = createArtboardAgentSurface()
    const stops = ['s1', 's2', 's3']
    const cases = [
      {
        args: { mode: 'align', align: 'left' },
        expected: { s2: { x: 0, y: 100 }, s3: { x: 0, y: 0 } },
      },
      { args: { mode: 'distribute', axis: 'h' }, expected: { s2: { x: 4000, y: 100 } } },
      {
        args: { mode: 'circle', center: 's2' },
        expected: {
          s1: { x: 2000, y: expect.closeTo(100 - Math.hypot(9920, 1180) / 2) },
          s2: { x: 2000, y: 100 },
          s3: { x: expect.closeTo(2000), y: expect.closeTo(100 + Math.hypot(9920, 1180) / 2) },
        },
      },
    ]
    for (const { args, expected } of cases) {
      const id = args.mode
      await agent.inspect({})
      value(await agent.beginRun({ runId: id, attachmentIds: [] }))
      const result = value(
        await agent.execute({
          runId: id,
          call: {
            id,
            name: 'design_apply',
            input: { ops: [{ op: 'arrangeBoards', stops, ...args }] },
          },
        }),
      )
      value(await agent.endRun({ runId: id }))
      expect(result.isError, result.output).toBeFalsy()
      expect(editor.documentNow.flyThrough).toMatchObject({ boards: expected })
      expect(editor.past).toHaveLength(1)
      editor.undo()
      expect(editor.documentNow.flyThrough).toEqual(flyThrough)
    }
    agent.dispose()

    const refused = applyDesignOps({ ...doc, flyThrough: { kind: 'road', theme: 'neon' } }, [
      { op: 'arrangeBoards', stops, mode: 'circle' },
    ])
    expect('failure' in refused && refused.failure.error).toMatch(/canvas fly-through/)
  })

  it('the catalog has a fly-through group and the guide a fly-through-recipes topic', () => {
    const group = designOpCatalogBody().groups.find((g) => g.name === 'flyThrough')!
    expect(group.ops).toEqual([
      'setFlyThrough',
      'setFlyThroughStop',
      'arrangeBoards',
      'addFlyThroughItem',
      'setFlyThroughItem',
      'removeFlyThroughItem',
    ])
    const topics = designGuideTopics()
    expect(topics.map((t) => t.name)).toContain('flyThrough')
    // the recipes are their own topic: a topic named like the group would hide behind its op list
    const recipes = topics.find((t) => t.name === 'fly-through-recipes')?.text() ?? ''
    expect(recipes).toContain('Recipes:')
    expect(recipes).toContain('setFlyThroughStop {stop, city:"Paris"}')
    expect(recipes).toContain('addFlyThroughItem {object:{body:"moon"')
  })
})

it('setFlyThrough sets slides and canvas ops act on the foreground canvas', async () => {
  const { call } = deckAgent()
  const apply = async (id: string, ops: Record<string, unknown>[]) => {
    const result = await call(id, 'design_apply', { ops })
    expect(result.isError, result.output).toBeFalsy()
  }
  await apply('foreground', [
    {
      op: 'setFlyThrough',
      kind: 'strip',
      theme: 'meadow',
      slides: 'canvas',
      card: null,
      depth: { tilt: 5 },
      tiltAtRest: true,
    },
    { op: 'setFlyThroughStop', stop: 's2', board: { x: 4000, y: 1000 } },
    { op: 'arrangeBoards', stops: ['s1', 's2'], mode: 'align', align: 'top' },
    { op: 'addFlyThroughItem', stop: 's1', dx: 60, role: 'coin', id: 'coin' },
    {
      op: 'addFlyThroughItem',
      element: { type: 'shape', shapeId: 'rect', x: 0, y: 0, width: 40, height: 40 },
      id: 'deco',
    },
    { op: 'setFlyThroughItem', id: 'deco', lift: 250 },
  ])
  expect(describeDesign(editor.documentNow)).toMatchObject({
    flyThrough: {
      slides: 'canvas',
      decorations: [{ id: 'deco', lift: 250 }],
      stops: [
        { stop: 's1', items: [{ id: 'coin' }] },
        { stop: 's2', board: { x: 4000, y: 540 } },
      ],
    },
  })
  await apply('hide', [{ op: 'setFlyThrough', kind: 'strip', slides: 'flat' }])
  expect(editor.doc.flyThrough).toMatchObject({
    slides: 'flat',
    card: null,
    depth: { tilt: 5 },
    tiltAtRest: true,
  })
  expect(editor.doc.flyThrough?.decorations).toHaveLength(1)
  await apply('restore', [
    { op: 'setFlyThrough', kind: 'strip', slides: 'canvas' },
    { op: 'removeFlyThroughItem', id: 'deco' },
    { op: 'setFlyThrough', kind: 'strip' },
  ])
  expect(editor.doc.flyThrough?.slides).toBe('canvas')
  expect(editor.doc.flyThrough?.decorations).toBeUndefined()
  await apply('clear', [{ op: 'setFlyThrough', kind: 'strip', slides: null }])
  expect(editor.doc.flyThrough?.slides).toBeUndefined()
})

it('setFlyThroughStop sets and clears camera and reveal', () => {
  const apply = (doc: ArtboardDocument, op: Record<string, unknown>) => {
    const result = applyDesignOps(doc, [op])
    if ('failure' in result) throw new Error(result.failure.error)
    return result.doc
  }
  const made = apply(deck(), { op: 'setFlyThrough', kind: 'canvas' })
  const stop = { op: 'setFlyThroughStop', stop: 's2' }
  const set = apply(made, { ...stop, camera: true, reveal: true })
  expect(set.flyThrough?.stops?.s2).toEqual({ camera: true, reveal: true })
  const cleared = apply(set, { ...stop, camera: null, reveal: null })
  expect(cleared.flyThrough?.stops?.s2).toEqual({})
  expect(applyDesignOps(made, [{ ...stop, camera: false, reveal: false }])).toHaveProperty(
    'failure',
  )

  const fields = designOpCatalogBody().ops.find((entry) => entry.op === stop.op)?.schema?.properties
  expect(fields).toHaveProperty('camera')
  expect(fields).toHaveProperty('reveal')
})
