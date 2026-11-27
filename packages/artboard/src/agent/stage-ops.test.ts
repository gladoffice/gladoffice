// SPDX-License-Identifier: Apache-2.0
// The continuous stage's ops (docs/spec/slides-stage.md, 6).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { serializeDoc } from '../export/gladoffice-file'
import { editor } from '../store/editorStore.svelte'
import type { CanvasStage, StripStage } from '../types-stage'
import { createDocument, createPage, createShape } from '../utils/factory'
import {
  applyDesignOps,
  describeDesign,
  designGuideTopics,
  designOpCatalogBody,
} from './design-ops'
import { dropStageOps, registerStageOps } from './stage-ops'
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
      { op: 'setStageStop', stop: 's2', board: { x: 3000, y: 400, rotation: -8, scale: 1.5 } },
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
      boards: { s2: { x: 3000, y: 400, rotation: -8, scale: 1.5 } },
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

  it('the catalog has a stage group and the guide a stage-recipes topic', () => {
    const group = designOpCatalogBody().groups.find((g) => g.name === 'stage')!
    expect(group.ops).toEqual([
      'setStage',
      'setStageStop',
      'addStageItem',
      'setStageItem',
      'removeStageItem',
    ])
    const topics = designGuideTopics()
    expect(topics.map((t) => t.name)).toContain('stage')
    // the recipes are their own topic: a topic named like the group would hide behind its op list
    expect(topics.find((t) => t.name === 'stage-recipes')?.text()).toContain('Recipes:')
  })
})
