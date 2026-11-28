// SPDX-License-Identifier: Apache-2.0
// The continuous stage's ops (docs/spec/slides-stage.md, 6).
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { glbBounds } from '@gladoffice/scene3d-core/embed'
import { serializeDoc } from '../export/gladoffice-file'
import { layerAssetIds, layerPreset } from '../stage/layers/presets'
import { findCity } from '../stage/space/cities'
import { OBJECT_SIZE } from '../stage/space/motion'
import { findPlace, searchPlaces } from '../stage/space/places'
import { editor } from '../store/editorStore.svelte'
import type { CanvasStage, FixedStage, SpaceStage, StripStage } from '../types-stage'
import { createDocument, createPage, createShape } from '../utils/factory'
import {
  applyDesignOps,
  applyDesignOpsInPlace,
  describeDesign,
  designGuideTopics,
  designOpCatalogBody,
} from './design-ops'
import { dropStageOps, prepareStagePresets, registerStageOps } from './stage-ops'
import { createArtboardAgentSurface } from './surface'

beforeAll(() => registerStageOps())
afterAll(() => dropStageOps())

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
    value(await agent.beginRun({ runId: id, attachmentIds: [] }))
    const result = value(await agent.execute({ runId: id, call: { id, name, input } }))
    value(await agent.endRun({ runId: id }))
    return result
  }
  const edit = async (id: string, op: Record<string, unknown>) => {
    const result = await call(id, 'design_apply', { ops: [op] })
    expect(result.isError, result.output).toBeFalsy()
    return editor.documentNow.stage as SpaceStage
  }
  return { agent, call, edit }
}

describe('stage ops', () => {
  it('stage ops set the stage, its stops and items and undo as one step', async () => {
    editor.loadDoc(deck())
    const before = serializeDoc(editor.doc)
    const agent = createArtboardAgentSurface()
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const ops = [
      { op: 'setStage', kind: 'strip', theme: 'meadow', ground: 0.8 },
      { op: 'setStageStop', stop: 's2', gap: 2400, duration: 2000, ease: 'settle' },
      { op: 'addStageItem', stop: 's2', dx: 600, role: 'coin', y: 160, id: 'c1' },
      { op: 'addStageItem', stop: 's2', dx: 900, role: 'block', id: 'b1' },
      { op: 'setStageItem', id: 'c1', dx: 700, y: null },
      { op: 'removeStageItem', id: 'b1' },
    ]
    const result = value(
      await agent.execute({ runId: 'r', call: { id: 'c', name: 'design_apply', input: { ops } } }),
    )
    expect(result.isError).toBeFalsy()
    value(await agent.endRun({ runId: 'r' }))
    const stage = editor.documentNow.stage as StripStage
    expect(stage).toMatchObject({ kind: 'strip', theme: 'meadow', ground: 0.8 })
    expect(stage.stops).toEqual({ s2: { gap: 2400, duration: 2000, ease: 'settle' } })
    expect(stage.items).toEqual([{ id: 'c1', stop: 's2', dx: 700, role: 'coin' }])
    // design read shows the stage by stop
    expect(describeDesign(editor.documentNow)).toMatchObject({
      stage: {
        kind: 'strip',
        theme: 'meadow',
        stops: [{ stop: 's1' }, { stop: 's2', gap: 2400, items: [{ id: 'c1' }] }],
      },
    })
    value(await agent.undoRun({ runId: 'r' }))
    expect(serializeDoc(editor.documentNow)).toBe(before)
    agent.dispose()
  })

  it('setStage sets layers and a preset in one undo step', async () => {
    editor.loadDoc(deck())
    const before = serializeDoc(editor.doc)
    const preset = layerPreset('snow-mountains')!
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
    const edit = async (ops: unknown[]) => {
      const stagePresets = await prepareStagePresets(ops, async () => svg)
      editor.mapDocument((draft) => {
        const result = applyDesignOpsInPlace(draft, ops, { stagePresets })
        if ('failure' in result) throw new Error(result.failure.error)
      })
    }
    const layers = {
      op: 'setStage',
      kind: 'canvas',
      layers: [{ colors: ['#112233'], depth: 5, repeat: 'none', align: 'top' }],
    }
    await edit([layers])
    expect(editor.documentNow.stage?.layers).toEqual([
      { colors: ['#112233'], depth: 2, repeat: 'none', align: 'top' },
    ])
    expect(describeDesign(editor.documentNow)).toMatchObject({
      stage: { layers: [{ kind: 'gradient', depth: 2, repeat: 'none', align: 'top' }] },
    })
    expect(editor.past).toHaveLength(1)
    editor.undo()
    expect(serializeDoc(editor.documentNow)).toBe(before)

    await edit([layers, { op: 'setStage', kind: 'canvas', preset: preset.id }])
    expect(editor.documentNow.stage?.layers).toEqual(preset.layers)
    expect(Object.keys(editor.documentNow.stage!.assets!)).toEqual(layerAssetIds(preset.layers))
    expect(describeDesign(editor.documentNow)).toMatchObject({
      stage: {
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
      { op: 'setStage', kind: 'canvas', layers: null },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.stage).toEqual({ kind: 'canvas' })
    editor.undo()
    expect(serializeDoc(editor.documentNow)).toBe(before)
  })

  it('setStage with a new strip theme copies its SVGs', async () => {
    const ops = [{ op: 'setStage', kind: 'strip', theme: 'track', preset: 'platformer-track' }]
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
    const stagePresets = await prepareStagePresets(ops, async () => svg)
    const doc = deck()
    const result = applyDesignOpsInPlace(doc, ops, { stagePresets })
    if ('failure' in result) throw new Error(result.failure.error)
    const stage = doc.stage as StripStage
    expect(stage.theme).toBe('track')
    expect(stage.assets?.['buildings-stadium-layer-back-flat-cut']).toBe(svg)
    expect(stage.assets?.['buildings-stadium-layer-mid-flat-cut']).toBe(svg)
  })

  it('setStage refuses to replace an unknown stage and removes it with kind null', () => {
    const doc = { ...deck(), unknownStage: { kind: 'future-space', stops: {} } }
    const out = applyDesignOps(doc, [{ op: 'setStage', kind: 'strip', theme: 'meadow' }])
    expect('failure' in out && out.failure.error).toMatch(/newer GladOffice/)
    expect(doc.unknownStage).toBeDefined()
    expect(doc.stage).toBeUndefined()
    const removed = applyDesignOps(doc, [{ op: 'setStage', kind: null }])
    if ('failure' in removed) throw new Error(removed.failure.error)
    expect(removed.doc.unknownStage).toBeUndefined()
  })

  it("the stage ops set a stop's rise and a road's foreground", () => {
    const out = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'road', theme: 'snow', foreground: 'skis' },
      { op: 'setStageStop', stop: 's2', bend: 0.5, rise: -3000 },
      { op: 'setStage', kind: 'road', theme: 'circuit' },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(out.doc.stage).toEqual({
      kind: 'road',
      theme: 'circuit',
      foreground: 'skis',
      stops: { s2: { bend: 0.5, rise: -3000 } },
    })

    const cleared = applyDesignOps(out.doc, [
      { op: 'setStage', kind: 'road', foreground: null },
      { op: 'setStageStop', stop: 's2', rise: null },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.stage).toEqual({
      kind: 'road',
      theme: 'circuit',
      foreground: null,
      stops: { s2: { bend: 0.5 } },
    })
    for (const rise of [-3001, 3001])
      expect(applyDesignOps(out.doc, [{ op: 'setStageStop', stop: 's2', rise }])).toHaveProperty(
        'failure',
      )
    expect(
      applyDesignOps(out.doc, [{ op: 'setStage', kind: 'road', foreground: 'bike' }]),
    ).toHaveProperty('failure')
  })

  it('space ops set boards, views and the environment, one undo step each', async () => {
    const { agent, call, edit } = deckAgent()

    const initial = await edit('add', { op: 'setStage', kind: 'space' })
    expect(initial).toEqual({ kind: 'space', environment: { theme: 'night' } })

    const board = { at: [200, 300, -3500], turn: [0, 35, 0], scale: 0.8 }
    const view = { eye: [800, 350, -2300], target: board.at, fov: 45, roll: 10 }
    const placed = await edit('place', {
      op: 'setStageStop',
      stop: 's2',
      board,
      shape: 'circle',
      view,
      duration: 2100,
    })
    const field = { layers: [{ kind: 'dust' }] }
    const styled = await edit('style', {
      op: 'setStage',
      kind: 'space',
      show: 'fade',
      environment: { theme: 'neon', field },
      theme: 'sunset',
    })
    const read = await call('read', 'design_read', {})
    expect(read.isError, read.output).toBeFalsy()
    expect(JSON.parse(read.output)).toMatchObject({
      stage: {
        kind: 'space',
        show: 'fade',
        environment: { theme: 'sunset', field },
        stops: [{ stop: 's1' }, { stop: 's2', board, shape: 'circle', view, duration: 2100 }],
      },
    })

    const invalid = await call('invalid', 'design_apply', {
      ops: [{ op: 'setStageStop', stop: 's2', view: { ...view, fov: 101 } }],
    })
    expect(invalid.isError).toBe(true)
    expect(invalid.output).toMatch(/view\.fov: .*100/)

    const cleared = await edit('clear', {
      op: 'setStageStop',
      stop: 's2',
      board: null,
      shape: null,
      view: null,
    })
    expect(cleared.stops).toEqual({ s2: { duration: 2100 } })
    for (const previous of [styled, placed, initial, undefined]) {
      editor.undo()
      expect(editor.documentNow.stage).toEqual(previous)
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
    const initial = await edit('stage', { op: 'setStage', kind: 'space' })
    const earth = await edit('earth', {
      op: 'addStageItem',
      id: 'earth',
      object: { body: 'earth', pose },
    })
    const model = await edit('model', {
      op: 'addStageItem',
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
      op: 'setStageItem',
      id: 'earth',
      pose: { ...pose, scale: 5 },
      name: 'Earth',
      spin: 15,
    })
    const motion = await edit('motion', {
      op: 'setStageItem',
      id: 'earth',
      stop: 's2',
      motion: 'spin',
    })
    expect(motion.objects?.[0]?.poses).toEqual({ s2: { ...pose, scale: 5, motion: 'spin' } })
    const placed = await edit('place', { op: 'setStageItem', id: 'earth', stop: 's2', pose: next })
    const read = await call('read', 'design_read', {})
    expect(read.isError, read.output).toBeFalsy()
    expect(read.output).not.toContain(src)
    expect(JSON.parse(read.output)).toMatchObject({
      stage: {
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
      op: 'setStageItem',
      id: 'earth',
      stop: 's2',
      motion: null,
    })
    expect(straight.objects?.[0]?.poses).toEqual({ s2: next })
    const cleared = await edit('clear', { op: 'setStageItem', id: 'earth', stop: 's2', pose: null })
    expect(cleared.objects?.[0]?.poses).toBeUndefined()
    const removed = await edit('remove', { op: 'removeStageItem', id: 'cube' })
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
      expect(editor.documentNow.stage).toEqual(previous)
    }
    expect(editor.past).toEqual([])
    agent.dispose()
  })

  it('a city stop sets the globe from the city table, an unknown city suggests others', () => {
    const city = findCity('Paris')!
    const result = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'space' },
      { op: 'setStageStop', stop: 's2', city: 'paris' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(describeDesign(result.doc)).toMatchObject({
      stage: { stops: [{ stop: 's1' }, { stop: 's2', globe: city }] },
    })
    const globe = { lat: -18, lon: 42, alt: 900, name: 'Island' }
    const custom = applyDesignOps(result.doc, [{ op: 'setStageStop', stop: 's2', globe }])
    if ('failure' in custom) throw new Error(custom.failure.error)
    expect(custom.doc.stage?.stops?.s2?.globe).toEqual(globe)
    const cleared = applyDesignOps(custom.doc, [{ op: 'setStageStop', stop: 's2', globe: null }])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.stage?.stops?.s2?.globe).toBeUndefined()

    const ambiguous = applyDesignOps(result.doc, [{ op: 'setStageStop', stop: 's2', city: 'San' }])
    expect(ambiguous).toMatchObject({
      failure: {
        error: expect.stringContaining(
          searchPlaces('San', 3)
            .map((c) => c.name)
            .join(', '),
        ),
      },
    })
    const typo = applyDesignOps(result.doc, [{ op: 'setStageStop', stop: 's2', city: 'Pariss' }])
    expect(typo).toMatchObject({ failure: { error: expect.stringContaining('Paris, ') } })
    const mixed = applyDesignOps(result.doc, [
      { op: 'setStageStop', stop: 's2', city: 'Paris', globe },
    ])
    expect(mixed).toMatchObject({ failure: { error: expect.stringMatching(/city.*globe/) } })
  })

  it('the city op takes a country and writes its altitude', () => {
    const result = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'space' },
      { op: 'addStageItem', object: { body: 'earth', pose: { at: [0, 0, -6000], scale: 4 } } },
      { op: 'setStageStop', stop: 's2', city: 'japan' },
      { op: 'setStageStop', stop: 's1', city: 'Pacific' },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    const japan = findPlace('Japan')!
    const radius = (OBJECT_SIZE / 2) * 4
    expect(result.doc.stage?.stops?.s2?.globe).toEqual({
      lat: japan.lat,
      lon: japan.lon,
      alt: japan.alt! * radius,
      name: 'Japan',
    })
    expect(result.doc.stage?.stops?.s1?.globe).toMatchObject({ name: 'Pacific Ocean' })
    // a city keeps the default altitude
    const paris = applyDesignOps(result.doc, [{ op: 'setStageStop', stop: 's2', city: 'Paris' }])
    if ('failure' in paris) throw new Error(paris.failure.error)
    expect(paris.doc.stage?.stops?.s2?.globe?.alt).toBeUndefined()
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
      { op: 'setStage', kind: 'space', environment, follow: 12 },
    ])
    if ('failure' in result) throw new Error(result.failure.error)
    expect(describeDesign(result.doc)).toMatchObject({ stage: { environment, follow: 12 } })
    const cleared = applyDesignOps(result.doc, [
      { op: 'setStage', kind: 'space', environment: { ...environment, fog: null } },
    ])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect(cleared.doc.stage).toMatchObject({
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
        applyDesignOps(result.doc, [{ op: 'setStage', kind: 'space', environment: patch }]),
      ).toHaveProperty('failure')
    }
    expect(
      applyDesignOps(result.doc, [{ op: 'setStage', kind: 'space', follow: 31 }]),
    ).toHaveProperty('failure')
  })

  it('the ops refuse what the stage cannot hold', () => {
    const fail =
      (ops: Record<string, unknown>[], doc = deck()) =>
      () => {
        const out = applyDesignOps(doc, ops)
        if ('failure' in out) throw new Error(out.failure.error)
      }
    expect(fail([{ op: 'setStageStop', stop: 's1', gap: 10 }])).toThrow(/no stage/)
    expect(fail([{ op: 'setStage', kind: 'strip' }])).toThrow(/theme/)
    expect(fail([{ op: 'setStage', kind: 'model', src: 'https://x/y.glb' }])).toThrow(/GLB/)
    expect(
      fail([
        { op: 'setStage', kind: 'road', theme: 'neon' },
        { op: 'addStageItem', stop: 's1', dx: 0, role: 'coin' },
      ]),
    ).toThrow(/platformer/)
    expect(
      fail([
        { op: 'setStage', kind: 'road', theme: 'neon' },
        { op: 'setStageStop', stop: 'nope', bend: 0.5 },
      ]),
    ).toThrow(/no stop/)
    // a design takes none of them
    const design = { ...deck(), kind: 'design' as const }
    expect(fail([{ op: 'setStage', kind: 'road', theme: 'neon' }], design)).toThrow()
  })

  it('stage ops accept a video', () => {
    const video = { ...deck(), kind: 'video' as const }
    const out = applyDesignOps(video, [
      { op: 'setStage', kind: 'strip', theme: 'meadow' },
      { op: 'setStageStop', stop: 's2', duration: 900 },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const doc = out.doc
    expect(doc.stage).toMatchObject({ kind: 'strip', stops: { s2: { duration: 900 } } })
    expect(describeDesign(doc)).toMatchObject({ stage: { kind: 'strip' } })
  })

  it("a website page's stage takes its sections as the stops", () => {
    const site = createDocument({ name: 'Site', width: 1440, height: 900 })
    site.kind = 'site'
    site.pages[0]!.elements = [{ ...createShape(), id: 'hero', role: 'section' as const }]
    const out = applyDesignOps(site, [
      { op: 'setStage', kind: 'road', theme: 'neon', page: 0 },
      { op: 'setStageStop', stop: 'hero', bend: -0.4, page: 0 },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    expect(out.doc.pages[0]!.stage).toEqual({
      kind: 'road',
      theme: 'neon',
      stops: { hero: { bend: -0.4 } },
    })
  })

  it('stage ops place a canvas: boards, decorations and depth', () => {
    const out = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'canvas', plane: '#102030', depth: { tilt: 12 } },
      {
        op: 'setStageStop',
        stop: 's2',
        board: { x: 3000, y: 400, rotation: -8, scale: 1.5, shape: 'rect' },
      },
      { op: 'setStageStop', stop: 's1', duration: 2000 },
      {
        op: 'addStageItem',
        element: { type: 'shape', x: 100, y: 200, width: 300, height: 300, fill: '#ff0000' },
        lift: 120,
        id: 'dec',
      },
      { op: 'setStageItem', id: 'dec', element: { x: 150 }, lift: null },
      {
        op: 'addStageItem',
        element: { type: 'text', text: 'Hi', x: 0, y: 0, width: 200, height: 80 },
        id: 'gone',
      },
      { op: 'removeStageItem', id: 'gone' },
      { op: 'setStage', kind: 'canvas', tiltAtRest: true },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const stage = out.doc.stage as CanvasStage
    expect(stage).toMatchObject({
      kind: 'canvas',
      plane: '#102030',
      depth: { tilt: 12 },
      tiltAtRest: true,
      boards: { s2: { x: 3000, y: 400, rotation: -8, scale: 1.5, shape: 'rect' } },
      stops: { s1: { duration: 2000 } },
    })
    expect(stage.decorations).toHaveLength(1)
    expect(stage.decorations![0]!.element).toMatchObject({ id: 'dec', type: 'shape', x: 150 })
    expect(stage.decorations![0]!.lift).toBeUndefined()
    const cleared = applyDesignOps(out.doc, [{ op: 'setStageStop', stop: 's2', board: null }])
    if ('failure' in cleared) throw new Error(cleared.failure.error)
    expect((cleared.doc.stage as CanvasStage).boards).toBeUndefined()
    // a platformer's item needs its stop, dx and role; a canvas decoration its element
    const strip = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'strip', theme: 'meadow' },
      { op: 'addStageItem', element: { type: 'shape', x: 0, y: 0, width: 1, height: 1 } },
    ])
    expect('failure' in strip && strip.failure.error).toMatch(/stop, dx and role/)
    const bare = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'canvas' },
      { op: 'addStageItem', stop: 's1', dx: 0, role: 'coin' },
    ])
    expect('failure' in bare && bare.failure.error).toMatch(/element/)
  })

  it('fixed camera ops add an object, key its state at a stop and clear it', () => {
    const out = applyDesignOps(deck(), [
      { op: 'setStage', kind: 'fixed', backdrop: '#102030' },
      {
        op: 'addStageItem',
        element: { type: 'shape', x: 100, y: 200, width: 300, height: 300, fill: '#ffcc00' },
        id: 'sun',
      },
      { op: 'setStageItem', id: 'sun', stop: 's2', state: { x: 600, fill: '#000000' } },
      { op: 'setStageItem', id: 'sun', stop: 's1', state: { opacity: 0.5 } },
      { op: 'setStageItem', id: 'sun', stop: 's1', state: null },
      { op: 'setStageItem', id: 'sun', element: { name: 'Sun' } },
    ])
    if ('failure' in out) throw new Error(out.failure.error)
    const stage = out.doc.stage as FixedStage
    expect(stage.backdrop).toBe('#102030')
    expect(stage.objects).toHaveLength(1)
    expect(stage.objects![0]!.element).toMatchObject({ id: 'sun', name: 'Sun', x: 100 })
    expect(stage.objects![0]!.states).toEqual({ s2: { x: 600, fill: '#000000' } })
    const read = describeDesign(out.doc) as unknown as { stage: { objects: unknown[] } }
    expect(read.stage.objects).toEqual([
      {
        id: 'sun',
        type: 'shape',
        name: 'Sun',
        box: [100, 200, 300, 300],
        states: { s2: { x: 600, fill: '#000000' } },
      },
    ])
    const bad = applyDesignOps(out.doc, [
      { op: 'setStageItem', id: 'sun', stop: 'nope', state: { x: 1 } },
    ])
    expect('failure' in bad && bad.failure.error).toMatch(/no stop/)
    const gone = applyDesignOps(out.doc, [{ op: 'removeStageItem', id: 'sun' }])
    if ('failure' in gone) throw new Error(gone.failure.error)
    expect((gone.doc.stage as FixedStage).objects).toBeUndefined()
  })

  it('arrangeBoards aligns, distributes and circles the boards in one undo step', async () => {
    const doc = deck()
    doc.pages.push({ ...createPage(), id: 's3' })
    const stage: CanvasStage = {
      kind: 'canvas',
      boards: { s1: { x: 0, y: 0 }, s2: { x: 2000, y: 100 }, s3: { x: 8000, y: 0 } },
    }
    doc.stage = stage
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
      expect(editor.documentNow.stage).toMatchObject({ boards: expected })
      expect(editor.past).toHaveLength(1)
      editor.undo()
      expect(editor.documentNow.stage).toEqual(stage)
    }
    agent.dispose()

    const refused = applyDesignOps({ ...doc, stage: { kind: 'road', theme: 'neon' } }, [
      { op: 'arrangeBoards', stops, mode: 'circle' },
    ])
    expect('failure' in refused && refused.failure.error).toMatch(/canvas stage/)
  })

  it('the catalog has a stage group and the guide a stage-recipes topic', () => {
    const group = designOpCatalogBody().groups.find((g) => g.name === 'stage')!
    expect(group.ops).toEqual([
      'setStage',
      'setStageStop',
      'arrangeBoards',
      'addStageItem',
      'setStageItem',
      'removeStageItem',
    ])
    const topics = designGuideTopics()
    expect(topics.map((t) => t.name)).toContain('stage')
    // the recipes are their own topic: a topic named like the group would hide behind its op list
    const recipes = topics.find((t) => t.name === 'stage-recipes')?.text() ?? ''
    expect(recipes).toContain('Recipes:')
    expect(recipes).toContain('setStageStop {stop, city:"Paris"}')
    expect(recipes).toContain('addStageItem {object:{body:"moon"')
  })
})
