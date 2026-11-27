// SPDX-License-Identifier: Apache-2.0
// The continuous stage's ops (docs/spec/slides-stage.md, 6).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { serializeDoc } from '../export/gladoffice-file'
import { editor } from '../store/editorStore.svelte'
import type { StripStage } from '../types-stage'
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

  it('space ops set boards, views and the environment, one undo step each', async () => {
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
      return editor.documentNow.stage
    }

    const initial = await edit('add', { op: 'setStage', kind: 'space' })
    expect(initial).toEqual({ kind: 'space', environment: { theme: 'night' } })

    const board = { at: [200, 300, -3500], turn: [0, 35, 0], scale: 0.8 }
    const view = { eye: [800, 350, -2300], target: board.at, fov: 45, roll: 10 }
    const placed = await edit('place', {
      op: 'setStageStop',
      stop: 's2',
      board,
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
        stops: [{ stop: 's1' }, { stop: 's2', board, view, duration: 2100 }],
      },
    })

    const invalid = await call('invalid', 'design_apply', {
      ops: [{ op: 'setStageStop', stop: 's2', view: { ...view, fov: 101 } }],
    })
    expect(invalid.isError).toBe(true)
    expect(invalid.output).toMatch(/view\.fov: .*100/)

    const cleared = await edit('clear', { op: 'setStageStop', stop: 's2', board: null, view: null })
    expect(cleared?.stops).toEqual({ s2: { duration: 2100 } })
    for (const previous of [styled, placed, initial, undefined]) {
      editor.undo()
      expect(editor.documentNow.stage).toEqual(previous)
    }
    expect(editor.past).toEqual([])
    agent.dispose()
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

  it('the catalog has a stage group and the guide a stage topic', () => {
    const group = designOpCatalogBody().groups.find((g) => g.name === 'stage')!
    expect(group.ops).toEqual([
      'setStage',
      'setStageStop',
      'addStageItem',
      'setStageItem',
      'removeStageItem',
    ])
    expect(designGuideTopics().map((t) => t.name)).toContain('stage')
  })
})
