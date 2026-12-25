// SPDX-License-Identifier: Apache-2.0
// The scene's agent part (docs/spec/scene3d.md, AI and outside agents).
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'
import { SAVE_THROUGH_WORKSPACE } from '@gladoffice/platform/agent-surface'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { OP_USAGE, SceneDoc, type Recipe, type RecipeBuilder } from '../src/doc/index'
import {
  applyOps,
  checkScene,
  createSceneAgentSurface,
  readScene,
  SCENE_OP_NAMES,
  defaultRecipes,
  LIBRARY_NOT_INSTALLED,
  type ModelLibrary,
  sceneAnimationGuide,
  sceneModellingGuide,
  sceneGroupOps,
  sceneGuide,
  sceneGuideIndex,
  sceneOpCatalogBody,
  sceneOpsGuide,
  librarySearch,
  renderRequest,
  SCENE_SYSTEM_PROMPT,
  sceneTools,
  type RecipeLoader,
} from '../src/agent/index'

/** a stand-in for `./recipe`'s buildRecipe: a box of the recipe's width, height and depth */
const buildRecipe: RecipeBuilder = (_recipe, values = {}) => {
  const group = new Group()
  const { width = 1, height = 1, depth = 1 } = values
  group.add(
    new Mesh(
      new BoxGeometry(width, height, depth).translate(0, height / 2, 0),
      new MeshStandardMaterial(),
    ),
  )
  return group
}

const TABLE: Recipe = {
  name: 'Table',
  params: [
    { id: 'width', label: 'Width', value: 1.2, min: 0.4, max: 3 },
    { id: 'height', label: 'Height', value: 0.72, min: 0.3, max: 1.2 },
  ],
  parts: [],
}
/** a stand-in for `./recipe`'s guide and gallery */
const recipes: RecipeLoader = async () => ({
  recipeGuide: async () => '# Recipes\n\nA recipe is plain JSON with params and parts.',
  galleryList: () => [{ id: 'table' }],
  loadGalleryRecipe: async (id) => {
    if (id !== 'table') throw new Error(`no gallery recipe "${id}"`)
    return structuredClone(TABLE)
  },
})

const newDoc = () => SceneDoc.create({ buildRecipe })

/** the tool names a surface offers the model */
const toolNames = async (agent: { inspect: (r: object) => Promise<unknown> }) =>
  value(
    (await agent.inspect({})) as { ok: true; value: { manifest: { tools: { name: string }[] } } },
  ).manifest.tools.map((t) => t.name)

const value = <T>(reply: { ok: true; value: T } | { ok: false; message: string }): T => {
  if (!reply.ok) throw new Error(reply.message)
  return reply.value
}

describe('scene guide', () => {
  test('the prompt and the guide say where a primitive stands and which way the front faces', () => {
    // a model placed spheres by their centres and put a face on the back (ai-eval, 2026-11-13)
    for (const text of [SCENE_SYSTEM_PROMPT, sceneOpsGuide()]) {
      expect(text).toContain("A primitive's position is the bottom centre of its shape")
      expect(text).toContain('The front faces +Z')
    }
    // saving and exporting go through the workspace tools
    expect(SCENE_SYSTEM_PROMPT).toContain(SAVE_THROUGH_WORKSPACE)
    expect(SCENE_SYSTEM_PROMPT).not.toContain('Never save, export')
  })

  test('the scene guide lists every operation of the catalog', async () => {
    const catalog = sceneOpCatalogBody()
    expect(catalog.ops.map((e) => e.op)).toEqual(SCENE_OP_NAMES)
    expect(SCENE_OP_NAMES).toEqual(Object.keys(OP_USAGE))
    expect(catalog.groups.map((g) => g.name)).toEqual(['ops', 'animation', 'modelling'])
    expect(sceneGroupOps('animation')).toEqual([
      'key',
      'unkey',
      'retime',
      'clip',
      'clipRemove',
      'duration',
    ])
    expect(sceneGroupOps('modelling')).toEqual(['mesh', 'boolean'])
    expect(
      [
        ...sceneGroupOps('ops'),
        ...sceneGroupOps('animation'),
        ...sceneGroupOps('modelling'),
      ].sort(),
    ).toEqual([...SCENE_OP_NAMES].sort())
    const texts = {
      ops: sceneOpsGuide(),
      animation: sceneAnimationGuide(),
      modelling: sceneModellingGuide(),
    }
    for (const group of ['ops', 'animation', 'modelling'] as const) {
      for (const op of sceneGroupOps(group)) {
        // the usage line is the one a rejected operation names
        expect(texts[group]).toContain(`${op} ${OP_USAGE[op]}`)
        expect(texts[group]).toMatch(new RegExp(`^${op}: `, 'm'))
      }
      expect((await sceneGuide(group)).output).toBe(texts[group])
    }
    expect(texts.ops).not.toMatch(/^key: /m)
    expect(texts.animation).toContain('scene clip')
    const index = sceneGuideIndex()
    expect(texts.modelling).toContain('{ tool: "extrude"')
    for (const topic of ['ops', 'animation', 'modelling', 'recipe', 'gallery'])
      expect(index).toContain(topic)
    for (const op of SCENE_OP_NAMES) expect(index).toContain(op)
    const guide = sceneTools().find((t) => t.tool.name === 'guide')!.tool
    expect(JSON.stringify(guide.inputSchema)).toContain(
      '"enum":["ops","animation","modelling","recipe","gallery"]',
    )
    const unknown = await sceneGuide('opz')
    expect(unknown.isError).toBe(true)
    expect(unknown.output).toContain('did you mean "ops"')
  })

  test("model3d_apply's description names every operation and every guide topic of its fields", () => {
    const apply = sceneTools().find((t) => t.tool.name === 'model3d_apply')!.tool
    for (const op of SCENE_OP_NAMES) expect(apply.description).toMatch(new RegExp(`\\b${op}\\b`))
    for (const topic of ['ops', 'animation', 'modelling'])
      expect(apply.description).toContain(`guide {"topic": "${topic}"}`)
  })

  test('the recipe and gallery guides come from ./recipe', async () => {
    const recipe = await sceneGuide('recipe', recipes)
    expect(recipe.output).toContain('A recipe is plain JSON')
    expect(recipe.output).toContain('"kind":"recipe"')
    const gallery = await sceneGuide('gallery', recipes)
    expect(gallery.output).toContain(
      'table: "Table"; width 1.2 (0.4 to 3), height 0.72 (0.3 to 1.2)',
    )
    const broken = await sceneGuide('gallery', async () => {
      throw new Error('recipes are not available')
    })
    expect(broken).toEqual({ output: 'recipes are not available', isError: true })
  })
})

describe('model3d_read', () => {
  test("model3d_read gives each object's size and bottom corner and the scene's extent", async () => {
    // asked how big a model is, a model said the scene gives no dimensions (ai-eval, 2026-11-13)
    const doc = newDoc()
    await doc.apply([
      {
        op: 'add',
        id: 'box',
        node: { kind: 'primitive', shape: 'box', params: { width: 2 }, position: [1, 0, -2] },
      },
      { op: 'add', id: 'g', node: { kind: 'group', position: [0, 1, 0] } },
      { op: 'add', id: 'ball', parent: 'g', node: { kind: 'primitive', shape: 'sphere' } },
      { op: 'add', id: 'sun', node: { kind: 'light', light: 'point' } },
    ])
    await applyOps(
      doc,
      [{ op: 'add', id: 't', node: { kind: 'recipe', recipe: 'table', position: [5, 0, 0] } }],
      { recipes },
    )
    const read = readScene(doc)
    const [box, group, sun, table] = read.tree
    expect(box).toMatchObject({ size: [2, 1, 1], min: [0, 0, -2.5] })
    expect(group!.children![0]).toMatchObject({ size: [1, 1, 1], min: [-0.5, 1, -0.5] })
    expect(table).toMatchObject({ size: [1.2, 0.72, 1], min: [4.4, 0, -0.5] })
    // groups, lights and cameras have no size of their own
    expect(group).not.toHaveProperty('size')
    expect(sun).not.toHaveProperty('size')
    expect(read.extent).toEqual({ size: [6.1, 2, 3], min: [-0.5, 0, -2.5] })
    // one node read: its own extent
    expect(readScene(doc, { node: 'g' }).extent).toEqual({ size: [1, 1, 1], min: [-0.5, 1, -0.5] })
  })

  test('model3d_read lists ids, kinds, transforms and parameters compactly', async () => {
    const doc = newDoc()
    await doc.apply([
      {
        op: 'add',
        id: 'box',
        node: {
          kind: 'primitive',
          shape: 'box',
          params: { width: 2 },
          material: { color: '#ff0000' },
          position: [1.23456, 0, -2],
          rotation: [0, 33.33333, 0],
        },
      },
      { op: 'add', id: 'g', node: { kind: 'group', name: 'Shelf' } },
      { op: 'add', parent: 'g', node: { kind: 'primitive', shape: 'sphere' } },
      { op: 'add', id: 'sun', node: { kind: 'light', light: 'directional' } },
      { op: 'visible', id: 'sun', visible: false },
    ])
    const read = readScene(doc)
    expect(read.scene).toEqual(doc.scene)
    expect(read.nodes).toBe(4)
    expect(read.triangles).toBeGreaterThan(0)
    expect(read.more).toBeUndefined()
    const [box, group, sun] = read.tree
    expect(box).toEqual({
      id: 'box',
      kind: 'primitive',
      name: 'Box',
      position: [1.235, 0, -2],
      rotation: [0, 33.333, 0],
      shape: 'box',
      params: { width: 2, height: 1, depth: 1 },
      material: { color: '#ff0000', roughness: 0.5 },
      size: expect.any(Array),
      min: expect.any(Array),
    })
    // default transforms, visibility and empty children are left out
    expect(group).toEqual({
      id: 'g',
      kind: 'group',
      name: 'Shelf',
      children: [expect.objectContaining({ kind: 'primitive', shape: 'sphere' })],
    })
    expect(group!.children![0]).not.toHaveProperty('position')
    expect(group!.children![0]).not.toHaveProperty('scale')
    expect(sun).toMatchObject({
      id: 'sun',
      kind: 'light',
      hidden: true,
      light: { light: 'directional' },
    })
    expect(sun!.position).toBeDefined()
    // one node and its children
    expect(readScene(doc, { node: 'g' }).tree.map((n) => n.id)).toEqual(['g'])
    expect(() => readScene(doc, { node: 'nope' })).toThrow('no node "nope"')
    // compact: a few hundred characters for four nodes (with sizes and the extent)
    expect(JSON.stringify(read).length).toBeLessThan(900)
  })

  test('model3d_read summarises a scene past the node limit with a note', async () => {
    const doc = newDoc()
    await doc.apply(
      Array.from({ length: 12 }, (_, i) => ({
        op: 'add' as const,
        node: {
          kind: 'primitive' as const,
          shape: 'box' as const,
          position: [i * 2, 0, 0] as [number, number, number],
        },
      })),
    )
    const read = readScene(doc, { limit: 5 })
    expect(read.tree).toHaveLength(5)
    expect(read.nodes).toBe(12)
    expect(read.more).toBe(7)
    expect(read.note).toContain('7 more node(s) not listed')
  })
  test("model3d_read reports the animation compactly and one node's keys in full", async () => {
    const doc = newDoc()
    await doc.apply([
      { op: 'add', id: 'a', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', id: 'g', node: { kind: 'group' } },
      { op: 'add', id: 'b', parent: 'g', node: { kind: 'primitive', shape: 'sphere' } },
    ])
    expect(readScene(doc).animation).toBeUndefined()
    const result = await applyOps(doc, [
      { op: 'duration', seconds: 2, fps: 24 },
      { op: 'key', id: 'a', property: 'position', time: 0, value: [0, 0, 0] },
      { op: 'key', id: 'a', property: 'position', time: 1, value: [1, 0, 0] },
      { op: 'key', id: 'a', property: 'position', time: 2, value: [2.00001, 0, 0], ease: 'smooth' },
      { op: 'key', id: 'b', property: 'visible', time: 0.5, value: false },
    ])
    expect(result).toMatchObject({ applied: true, ops: 5 })
    const read = readScene(doc)
    expect(read.animation).toEqual({
      duration: 2,
      fps: 24,
      tracks: [
        { id: 'a', property: 'position', keys: 3, from: 0, to: 2 },
        { id: 'b', property: 'visible', keys: 1, from: 0.5, to: 0.5 },
      ],
    })
    // one node's subtree: only its tracks
    expect(readScene(doc, { node: 'g' }).animation!.tracks).toEqual([
      { id: 'b', property: 'visible', keys: 1, from: 0.5, to: 0.5 },
    ])
    // one node's keys in full, rounded
    expect(readScene(doc, { keys: 'a' }).animation!.tracks![0]).toEqual({
      id: 'a',
      property: 'position',
      keys: [
        { time: 0, value: [0, 0, 0], ease: 'linear' },
        { time: 1, value: [1, 0, 0], ease: 'linear' },
        { time: 2, value: [2, 0, 0], ease: 'smooth' },
      ],
    })
    expect(() => readScene(doc, { keys: 'nope' })).toThrow('no node "nope"')
    // an unknown animation field is named like any other
    expect(
      await applyOps(doc, [{ op: 'key', id: 'a', property: 'position', tme: 1 }]),
    ).toMatchObject({
      applied: false,
      failure: {
        reason: 'unknown_field',
        field: 'tme',
        did_you_mean: 'time',
        usage: `Usage: ${OP_USAGE.key}`,
      },
    })
  })
})

describe('model3d_apply', () => {
  test('model3d_apply rejects a bad batch naming its index, reason and usage and changes nothing', async () => {
    const doc = newDoc()
    await doc.apply([{ op: 'add', id: 'a', node: { kind: 'primitive', shape: 'box' } }])
    const before = JSON.stringify(doc.describe())
    const result = await applyOps(doc, [
      { op: 'add', node: { kind: 'primitive', shape: 'sphere' } },
      { op: 'transform', id: 'a', position: [0, 1] },
    ])
    expect(result).toEqual({
      applied: false,
      failure: {
        index: 1,
        op: 'transform',
        error: 'position must be [x, y, z]',
        reason: 'op_rejected',
        usage: `Usage: ${OP_USAGE.transform}`,
      },
    })
    expect(JSON.stringify(doc.describe())).toBe(before)
    expect(doc.canUndo).toBe(true)
    doc.undo()
    expect(doc.canUndo).toBe(false)
    // a missing node names the ids there are
    const missing = await applyOps(doc, [{ op: 'remove', id: 'b' }])
    expect(missing).toMatchObject({
      applied: false,
      failure: { index: 0, reason: 'target_not_found', usage: `Usage: ${OP_USAGE.remove}` },
    })
    expect(await applyOps(doc, [])).toMatchObject({ applied: false, failure: { index: 0 } })
  })

  test('model3d_apply names an unknown op or field with a did-you-mean', async () => {
    const doc = newDoc()
    const op = await applyOps(doc, [{ op: 'transfrom', id: 'x' }])
    expect(op).toMatchObject({
      applied: false,
      failure: { index: 0, op: 'transfrom', reason: 'unknown_op', did_you_mean: 'transform' },
    })
    const field = await applyOps(doc, [
      { op: 'add', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', node: { kind: 'primitive', shape: 'box', positon: [0, 0, 0] } },
    ])
    expect(field).toMatchObject({
      applied: false,
      failure: {
        index: 1,
        op: 'add',
        error: expect.stringContaining('unknown field "node.positon"'),
        reason: 'unknown_field',
        field: 'node.positon',
        did_you_mean: 'node.position',
        usage: `Usage: ${OP_USAGE.add}`,
      },
    })
    expect(doc.describe()).toEqual([])
  })

  test('model3d_apply is one undo step and returns the ids it created', async () => {
    const doc = newDoc()
    const result = await applyOps(doc, [
      { op: 'add', id: 'a', node: { kind: 'primitive', shape: 'box' } },
      { op: 'add', node: { kind: 'camera', camera: 'perspective' } },
      { op: 'duplicate', id: 'a', newId: 'b' },
    ])
    expect(result).toEqual({ applied: true, ops: 3, created: ['a', 'b', 'n2'], removed: [] })
    const removed = await applyOps(doc, [{ op: 'remove', id: 'b' }])
    expect(removed).toEqual({ applied: true, ops: 1, created: [], removed: ['b'] })
    doc.undo()
    doc.undo()
    expect(doc.describe()).toEqual([])
    expect(doc.canUndo).toBe(false)
  })

  test('model3d_apply adds a gallery recipe by its id', async () => {
    const doc = newDoc()
    const result = await applyOps(
      doc,
      [{ op: 'add', id: 't', node: { kind: 'recipe', recipe: 'table', params: { width: 2 } } }],
      { recipes },
    )
    expect(result).toMatchObject({ applied: true, created: ['t'] })
    expect(readScene(doc).tree[0]).toMatchObject({
      id: 't',
      kind: 'recipe',
      recipe: 'Table',
      params: { width: 2, height: 0.72 },
    })
    const typo = await applyOps(doc, [{ op: 'add', node: { kind: 'recipe', recipe: 'tabel' } }], {
      recipes,
    })
    expect(typo).toMatchObject({
      applied: false,
      failure: {
        index: 0,
        reason: 'target_not_found',
        did_you_mean: 'table',
        available: ['table'],
      },
    })
  })
})

describe('model3d_check', () => {
  test('model3d_check finds objects below the ground, stacked duplicates, no light, no camera and a heavy scene', async () => {
    const doc = newDoc()
    expect(checkScene(doc).map((i) => i.code)).toEqual(['no_light', 'no_camera'])
    await doc.apply([
      { op: 'add', id: 'low', node: { kind: 'primitive', shape: 'box', position: [0, -0.5, 0] } },
      { op: 'add', id: 'a', node: { kind: 'primitive', shape: 'sphere', position: [3, 0, 0] } },
      { op: 'duplicate', id: 'a', newId: 'b' },
      { op: 'add', node: { kind: 'primitive', shape: 'plane', params: { width: 20, depth: 20 } } },
      { op: 'add', node: { kind: 'light', light: 'point' } },
      { op: 'add', node: { kind: 'camera', camera: 'perspective' } },
    ])
    const issues = checkScene(doc)
    expect(issues.map((i) => i.code)).toEqual(['below_ground', 'overlap'])
    expect(issues[0]).toMatchObject({ level: 'warning', id: 'low' })
    expect(issues[0]!.message).toContain('0.50 m below the ground')
    expect(issues[1]).toMatchObject({ level: 'warning', ids: ['a', 'b'] })
    // a moved copy is no longer stacked; a hidden one is not checked
    await doc.apply([
      { op: 'transform', id: 'b', position: [5, 0, 0] },
      { op: 'visible', id: 'low', visible: false },
    ])
    expect(checkScene(doc)).toEqual([])
    await doc.apply([
      {
        op: 'add',
        id: 'hi',
        node: {
          kind: 'primitive',
          shape: 'sphere',
          params: { segments: 128 },
          position: [9, 0, 0],
        },
      },
      ...Array.from({ length: 70 }, (_, i) => ({
        op: 'duplicate' as const,
        id: 'hi',
        newId: `c${i}`,
      })),
      ...Array.from({ length: 70 }, (_, i) => ({
        op: 'transform' as const,
        id: `c${i}`,
        position: [9, 0, 2 + i * 2] as [number, number, number],
      })),
    ])
    expect(checkScene(doc).map((i) => i.code)).toEqual(['triangles'])
  })

  test('model3d_check finds an object floating with nothing under it', async () => {
    // a model placed primitives by their centres (ai-eval, 2026-11-13)
    const doc = newDoc()
    await doc.apply([
      { op: 'add', node: { kind: 'primitive', shape: 'plane', params: { width: 20, depth: 20 } } },
      { op: 'add', node: { kind: 'light', light: 'point' } },
      { op: 'add', node: { kind: 'camera', camera: 'perspective' } },
      { op: 'add', id: 'cube', node: { kind: 'primitive', shape: 'box' } },
      {
        op: 'add',
        id: 'ball',
        node: {
          kind: 'primitive',
          shape: 'sphere',
          params: { radius: 0.35 },
          position: [0, 1.35, 0],
        },
      },
      {
        op: 'add',
        id: 'rolling',
        node: {
          kind: 'primitive',
          shape: 'sphere',
          params: { radius: 0.4 },
          position: [4, 0.4, 0],
        },
      },
    ])
    const issues = checkScene(doc)
    expect(issues.map((i) => [i.code, i.id])).toEqual([
      ['floating', 'ball'],
      ['floating', 'rolling'],
    ])
    expect(issues[0]).toMatchObject({ level: 'warning' })
    expect(issues[0]!.message).toContain('0.35 m above what is under it (y = 1.00)')
    expect(issues[1]!.message).toContain('0.40 m above what is under it (y = 0.00)')
    // resting on top, or sunk a little into the one below, is not floating
    await doc.apply([
      { op: 'transform', id: 'ball', position: [0, 1, 0] },
      { op: 'transform', id: 'rolling', position: [0, 0.8, 0] },
    ])
    expect(checkScene(doc)).toEqual([])
  })
})

describe('scene agent surface', () => {
  test('the scene agent surface reads, applies one undo step per call and undoes a run while it is the latest', async () => {
    const doc = newDoc()
    let selected: string[] = []
    const agent = createSceneAgentSurface(doc, { recipes, selection: () => selected })
    const run = async (
      runId: string,
      calls: { name: string; input: Record<string, unknown> }[],
    ) => {
      await agent.inspect({})
      value(await agent.beginRun({ runId, attachmentIds: [] }))
      const out = []
      for (const [i, call] of calls.entries())
        out.push(value(await agent.execute({ runId, call: { id: `c${i}`, ...call } })))
      value(await agent.endRun({ runId }))
      return out
    }
    const [guide, first, second, read, check] = await run('r1', [
      { name: 'guide', input: { topic: 'gallery' } },
      {
        name: 'model3d_apply',
        input: { ops: [{ op: 'add', id: 't', node: { kind: 'recipe', recipe: 'table' } }] },
      },
      {
        name: 'model3d_apply',
        input: { ops: [{ op: 'add', node: { kind: 'light', light: 'spot' } }] },
      },
      { name: 'model3d_read', input: {} },
      { name: 'model3d_check', input: {} },
    ])
    expect(guide!.output).toContain('table: "Table"')
    expect(first).toMatchObject({ mutated: true, summary: 'Added 1 object(s)' })
    expect(JSON.parse(first!.output)).toMatchObject({ applied: true, created: ['t'] })
    expect(second!.mutated).toBe(true)
    expect(JSON.parse(read!.output).tree.map((n: { id: string }) => n.id)).toEqual(['t', 'n2'])
    expect(JSON.parse(check!.output).issues.map((i: { code: string }) => i.code)).toEqual([
      'no_camera',
    ])
    // a rejected batch is an error with the failure and changes nothing
    const [bad] = await run('r2', [
      { name: 'model3d_apply', input: { ops: [{ op: 'remove', id: 'x' }] } },
    ])
    expect(bad!.isError).toBe(true)
    expect(JSON.parse(bad!.output).failure).toMatchObject({ index: 0, reason: 'target_not_found' })
    // the run's two steps are undone together
    expect(value(await agent.undoRun({ runId: 'r1' }))).toBe('undone')
    expect(doc.describe()).toEqual([])
    expect(value(await agent.undoRun({ runId: 'r2' }))).toBe('gone')
    // after a later edit of the user's, a run is no longer the latest
    await run('r3', [
      {
        name: 'model3d_apply',
        input: { ops: [{ op: 'add', node: { kind: 'primitive', shape: 'box' } }] },
      },
    ])
    await doc.apply([{ op: 'add', node: { kind: 'group' } }])
    expect(value(await agent.undoRun({ runId: 'r3' }))).toBe('not-latest')
    // the selection and the document context
    selected = ['n1']
    const selectionId = agent.captureSelection()
    expect(selectionId).not.toBeNull()
    const context = value(await agent.inspect({ selectionId: selectionId! }))
    expect(context.manifest.domain).toBe('scene3d')
    expect(context.manifest.tools.map((t) => t.name)).toEqual([
      'model3d_read',
      'model3d_apply',
      'model3d_check',
      'guide',
    ])
    expect(context.selection?.summary).toBe('n1 "Box"')
    // what the user added since is said before the document
    expect(context.document).toContain('The document changed since')
    const [document] = context.document.match(/^\{[^]*/m)!
    expect(JSON.parse(document)).toMatchObject({ nodes: 2, selected: ['n1'] })
    agent.dispose()
  })

  test('removing many nodes asks the user first', async () => {
    const doc = newDoc()
    await doc.apply(
      Array.from({ length: 9 }, (_, i) => ({
        op: 'add' as const,
        id: `b${i}`,
        node: { kind: 'primitive' as const, shape: 'box' as const },
      })),
    )
    const agent = createSceneAgentSurface(doc)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const assess = (ops: unknown[]) =>
      agent.assess!({ runId: 'r', call: { id: 'c', name: 'model3d_apply', input: { ops } } })
    expect(value(await assess([{ op: 'remove', id: 'b0' }]))).toBeNull()
    expect(
      value(await assess(Array.from({ length: 8 }, (_, i) => ({ op: 'remove', id: `b${i}` })))),
    ).toEqual({ kind: 'delete-content', count: 8, unit: 'elements' })
    agent.dispose()
  })
})

// the same paths with the real ./recipe (no stand-ins): the guides and a gallery recipe
describe('with the real ./recipe', () => {
  test('the recipe and gallery guides come from ./recipe', async () => {
    const recipe = await sceneGuide('recipe', defaultRecipes)
    expect(recipe.isError).toBeUndefined()
    expect(recipe.output).toContain('# Writing a recipe')
    expect(recipe.output).toContain('"kind":"recipe"')
    const gallery = await sceneGuide('gallery')
    expect(gallery.isError).toBeUndefined()
    expect(gallery.output).toContain('table: "Table"; width 1.2 (0.4 to 3)')
    expect(gallery.output).toContain('bookcase: ')
    expect(gallery.output.split('\n').filter((l) => /^ {2}[a-z-]+: "/.test(l))).toHaveLength(40)
  })

  test('model3d_apply adds a gallery recipe by its id', async () => {
    const doc = SceneDoc.create()
    const result = await applyOps(doc, [
      { op: 'add', id: 't', node: { kind: 'recipe', recipe: 'table', params: { width: 2 } } },
    ])
    expect(result).toMatchObject({ applied: true, created: ['t'] })
    const read = readScene(doc)
    expect(read.tree[0]).toMatchObject({
      id: 't',
      kind: 'recipe',
      recipe: 'Table',
      params: { width: 2, depth: 0.7, height: 0.74 },
    })
    // the real build: a top and legs, about 2 m wide
    expect(read.triangles).toBeGreaterThanOrEqual(60)
    const resized = await applyOps(doc, [{ op: 'set', id: 't', params: { width: 1 } }])
    expect(resized).toMatchObject({ applied: true })
    expect(readScene(doc).tree[0]!.params).toMatchObject({ width: 1 })
    expect(checkScene(doc).map((i) => i.code)).toEqual(['no_light', 'no_camera'])
    doc.dispose()
  })
})

/** a library stand-in: one model, a saved box, whose id is `kenney-test-box` */
async function fakeLibrary(): Promise<ModelLibrary & { asked: string[] }> {
  const source = newDoc()
  await source.apply([{ op: 'add', node: { kind: 'primitive', shape: 'box' } }])
  const glb = await source.save()
  const asked: string[] = []
  const hit = {
    id: 'kenney-test-box',
    name: 'Test box',
    category: 'shapes',
    size: [1, 1, 1] as [number, number, number],
    triangles: 12,
  }
  return {
    asked,
    search: async (query, options) => {
      asked.push(`${query}|${options?.category ?? ''}|${options?.limit ?? ''}`)
      return query.includes('box') ? [hit] : []
    },
    bytes: async (id) => {
      if (id !== hit.id) throw new Error(`no library model "${id}"`)
      return glb
    },
  }
}

describe('the model library and pictures', () => {
  test('model3d_apply adds a library model by its id', async () => {
    const doc = newDoc()
    const library = await fakeLibrary()
    const result = await applyOps(
      doc,
      [
        {
          op: 'add',
          id: 'm',
          node: { kind: 'model', library: 'kenney-test-box', position: [2, 0, 0] },
        },
      ],
      { library },
    )
    expect(result).toMatchObject({ applied: true, created: ['m'] })
    expect(readScene(doc).tree[0]).toMatchObject({
      id: 'm',
      kind: 'model',
      position: [2, 0, 0],
      size: [1, 1, 1],
      min: [1.5, 0, -0.5],
    })
    // a model's materials by slot: colour, metalness and roughness
    const model = readScene(doc).tree[0]!
    expect(Object.keys(model.materials!)).toEqual(model.slots)
    expect(Object.values(model.materials!)[0]).toMatchObject({
      color: expect.stringMatching(/^#[0-9a-f]{6}$/),
      roughness: expect.any(Number),
    })
    expect(readScene(doc).triangles).toBe(12)
    const unknown = await applyOps(doc, [{ op: 'add', node: { kind: 'model', library: 'nope' } }], {
      library,
    })
    expect(unknown).toMatchObject({
      applied: false,
      failure: { index: 0, reason: 'target_not_found', error: 'no library model "nope"' },
    })
    const none = await applyOps(doc, [
      { op: 'add', node: { kind: 'model', library: 'kenney-test-box' } },
    ])
    expect(none).toMatchObject({ applied: false, failure: { error: LIBRARY_NOT_INSTALLED } })
    expect(doc.describe()).toHaveLength(1)
  })

  test('Undo run keeps what the person added while a library model loaded', async () => {
    const doc = newDoc()
    const library = await fakeLibrary()
    const bytes = library.bytes
    let loading: (() => void) | undefined
    library.bytes = async (id) => {
      await new Promise<void>((resolve) => (loading = resolve))
      return bytes(id)
    }
    const agent = createSceneAgentSurface(doc, { library })
    await agent.inspect({})
    await agent.beginRun({ runId: 'r', attachmentIds: [] })
    const add = (node: object) =>
      agent.execute({
        runId: 'r',
        call: { id: 'c', name: 'model3d_apply', input: { ops: [{ op: 'add', node }] } },
      })
    value(await add({ kind: 'primitive', shape: 'box' }))
    const model = add({ kind: 'model', library: 'kenney-test-box' })
    await vi.waitFor(() => expect(loading).toBeDefined())
    await doc.apply([{ op: 'add', id: 'mine', node: { kind: 'primitive', shape: 'sphere' } }])
    loading!()
    expect(await model).toMatchObject({ ok: false, code: 'stale' })
    await agent.endRun({ runId: 'r' })
    expect(value(await agent.undoRun({ runId: 'r' }))).toBe('not-latest')
    expect(doc.describe()).toHaveLength(2)
    agent.dispose()
  })

  test('a batch the person overtook while its model loaded builds nothing', async () => {
    const build = vi.fn(buildRecipe)
    const doc = SceneDoc.create({ buildRecipe: build })
    const library = await fakeLibrary()
    const { bytes } = library
    library.bytes = async (id) => {
      await doc.apply([{ op: 'add', id: 'mine', node: { kind: 'group' } }])
      return bytes(id)
    }
    const agent = createSceneAgentSurface(doc, { library })
    await agent.inspect({})
    await agent.beginRun({ runId: 'r', attachmentIds: [] })
    const ops = [
      { op: 'add', node: { kind: 'recipe', recipe: TABLE } },
      { op: 'add', node: { kind: 'model', library: 'kenney-test-box' } },
    ]
    const call = { id: 'c', name: 'model3d_apply', input: { ops } }
    expect(await agent.execute({ runId: 'r', call })).toMatchObject({ ok: false, code: 'stale' })
    expect(build).not.toHaveBeenCalled()
    expect(doc.describe().map((node) => node.id)).toEqual(['mine'])
    agent.dispose()
  })

  test('Stop ends the download of a library model, and the next run starts', async () => {
    const doc = newDoc()
    const library = await fakeLibrary()
    let asked = false
    library.bytes = (_id, signal) =>
      new Promise((_, reject) => {
        asked = true
        signal?.addEventListener('abort', () => reject(signal.reason))
      })
    const agent = createSceneAgentSurface(doc, { library })
    await agent.inspect({})
    await agent.beginRun({ runId: 'r', attachmentIds: [] })
    const ops = [{ op: 'add', node: { kind: 'model', library: 'kenney-test-box' } }]
    const call = { id: 'c', name: 'model3d_apply', input: { ops } }
    const adding = agent.execute({ runId: 'r', call })
    await vi.waitFor(() => expect(asked).toBe(true))
    agent.abortRun()
    await adding
    await agent.endRun({ runId: 'r' })
    expect(await agent.beginRun({ runId: 'next', attachmentIds: [] })).toMatchObject({ ok: true })
    expect(doc.describe()).toEqual([])
    agent.dispose()
  })

  test('model3d_library_search lists library models, and says when the library is not installed', async () => {
    const doc = newDoc()
    const library = await fakeLibrary()
    const agent = createSceneAgentSurface(doc, { library })
    expect(await toolNames(agent)).toContain('model3d_library_search')
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const call = async (input: Record<string, unknown>) =>
      value(
        await agent.execute({
          runId: 'r',
          call: { id: 'c', name: 'model3d_library_search', input },
        }),
      )
    const found = await call({ query: 'box', category: 'shapes', limit: 5 })
    expect(JSON.parse(found.output).results).toEqual([
      expect.objectContaining({ id: 'kenney-test-box', name: 'Test box', size: [1, 1, 1] }),
    ])
    expect(library.asked).toEqual(['box|shapes|5'])
    expect(JSON.parse((await call({ query: 'tree' })).output)).toMatchObject({ results: [] })
    expect((await call({})).isError).toBe(true)
    agent.dispose()
    // without a library the tool is left out, and the shared answer says why
    const bare = createSceneAgentSurface(doc)
    expect(await toolNames(bare)).not.toContain('model3d_library_search')
    expect(await librarySearch(undefined, { query: 'box' })).toEqual({
      output: LIBRARY_NOT_INSTALLED,
      isError: true,
    })
    bare.dispose()
  })

  test("model3d_render renders through the editor's hook and is absent without it", async () => {
    const doc = newDoc()
    const asked: unknown[] = []
    const agent = createSceneAgentSurface(doc, {
      render: async (request) => {
        asked.push(request)
        return `Rendered a ${request.width} × ${request.height} ${request.format.toUpperCase()}`
      },
    })
    expect(await toolNames(agent)).toContain('model3d_render')
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const render = async (input: Record<string, unknown>) =>
      value(await agent.execute({ runId: 'r', call: { id: 'c', name: 'model3d_render', input } }))
    expect((await render({})).output).toBe('Rendered a 1920 × 1080 PNG')
    expect(
      (await render({ width: 800, height: 600, format: 'webp', transparent: true })).output,
    ).toBe('Rendered a 800 × 600 WEBP')
    expect(asked).toEqual([
      { width: 1920, height: 1080, format: 'png', transparent: false },
      { width: 800, height: 600, format: 'webp', transparent: true },
    ])
    const bad = await render({ format: 'jpeg', transparent: true })
    expect(bad).toMatchObject({ isError: true })
    expect(bad.output).toContain('JPEG cannot be transparent')
    expect(renderRequest({ width: 9000 })).toContain('16 to 8192')
    expect(asked).toHaveLength(2)
    agent.dispose()
    const plain = createSceneAgentSurface(doc)
    expect(await toolNames(plain)).not.toContain('model3d_render')
    plain.dispose()
  })
})

describe('loading', () => {
  test("the agent stays out of the document, the view and the editor's first open", () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const files = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? files(join(dir, e.name))
          : /\.(ts|svelte)$/.test(e.name)
            ? [join(dir, e.name)]
            : [],
      )
    // a static import (type-only imports are erased); import('…') on use is fine
    const staticAgent = (file: string, pattern: RegExp) =>
      [
        ...readFileSync(file, 'utf8').matchAll(
          /^\s*import\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]/gm,
        ),
      ]
        .map((m) => m[1]!)
        .filter((source) => pattern.test(source))
        .map((source) => `${file}: ${source}`)
    const core = ['doc', 'view', 'io', 'anim', 'render', 'recipe'].flatMap((d) =>
      files(join(here, '../src', d)),
    )
    expect(core.length).toBeGreaterThan(10)
    expect(core.flatMap((f) => staticAgent(f, /(^|\/)agent(\/|$)/))).toEqual([])
    const editor = join(here, '../../../apps/scene3d/src')
    const editorFiles = files(editor)
    expect(editorFiles.length).toBeGreaterThan(0)
    expect(editorFiles.flatMap((f) => staticAgent(f, /scene3d-core\/(src\/)?agent/))).toEqual([])
  })
})
