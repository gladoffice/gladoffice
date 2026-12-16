// SPDX-License-Identifier: Apache-2.0
// The 3D scene domain of the CLI (docs/spec/scene3d.md, AI and outside agents).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { OP_USAGE, SceneDoc } from '@gladoffice/scene3d-core/doc'
import { sceneRecipes } from '../src/formats/scene'
import { run, tempDir } from './helpers'
import { injectLibrary, injectRecipes, LIBRARY_CHAIR } from './scene-helpers'

// the 3D commands and ops with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const ANIMATION_OPS = ['key', 'unkey', 'retime', 'clip', 'clipRemove', 'duration']
const MODELLING_OPS = ['mesh', 'boolean']
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

function writeOps(dir: string, ops: unknown[], name = 'ops.json') {
  const path = join(dir, name)
  writeFileSync(path, JSON.stringify(ops))
  return path
}

const FIRST = [
  {
    op: 'add',
    id: 'floor',
    node: { kind: 'primitive', shape: 'plane', params: { width: 10, depth: 10 } },
  },
  {
    op: 'add',
    id: 'box',
    node: {
      kind: 'primitive',
      shape: 'box',
      params: { width: 2 },
      material: { color: '#4c6ef5' },
      position: [1, 0, -1],
      rotation: [0, 45, 0],
    },
  },
  { op: 'add', id: 'table', node: { kind: 'recipe', recipe: 'table', params: { width: 1.6 } } },
  { op: 'add', id: 'sun', node: { kind: 'light', light: 'directional', position: [3, 5, 4] } },
]

beforeAll(injectRecipes)

describe('scene command', () => {
  it('model3d_create writes a GLB that model3d_read reads back', async () => {
    const dir = tempDir()
    const created = await cli(
      ['model3d', 'create', '--out', 'room.glb', '--ops', writeOps(dir, FIRST)],
      dir,
    )
    expect(created.code, created.stdout).toBe(0)
    expect(created.json().detail).toMatchObject({
      nodes: 4,
      created: ['floor', 'box', 'table', 'sun'],
      check: { warnings: 0, notes: 1 },
    })
    const bytes = readFileSync(join(dir, 'room.glb'))
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('glTF')
    const read = await cli(['model3d', 'read', 'room.glb'], dir)
    expect(read.code, read.stdout).toBe(0)
    const detail = read.json().detail
    expect(detail.nodes).toBe(4)
    expect(detail.tree.map((n: { id: string }) => n.id)).toEqual(['floor', 'box', 'table', 'sun'])
    expect(detail.tree[1]).toMatchObject({
      kind: 'primitive',
      shape: 'box',
      position: [1, 0, -1],
      rotation: [0, 45, 0],
      params: { width: 2, height: 1, depth: 1 },
      material: { color: '#4c6ef5' },
    })
    expect(detail.tree[2]).toMatchObject({
      kind: 'recipe',
      recipe: 'Table',
      params: { width: 1.6 },
    })
    // the human form: a summary line and one line per node
    const human = await run(['model3d', 'read', 'room.glb'], { cwd: dir, env })
    expect(human.stdout).toContain('room.glb: 4 node(s)')
    // sizes in metres: each object's and the scene's (shared with the in-app read)
    expect(detail.extent).toEqual({ size: expect.any(Array), min: expect.any(Array) })
    expect(detail.tree[2]).toMatchObject({ size: [1.6, expect.any(Number), expect.any(Number)] })
    expect(human.stdout).toMatch(/, extent [\d.]+x[\d.]+x[\d.]+ m from /)
    expect(human.stdout).toMatch(/table recipe.*"Table".*size 1\.6x/)
    expect(human.stdout).toMatch(/box primitive box "Box"\s+at 1,0,-1\s+rot 0,45,0/)
    // an empty scene, and no overwriting without force
    expect((await cli(['model3d', 'create', '--out', 'empty.glb'], dir)).json().detail.nodes).toBe(
      0,
    )
    expect((await cli(['model3d', 'create', '--out', 'room.glb'], dir)).code).not.toBe(0)
    expect((await cli(['model3d', 'create', '--out', 'room.obj'], dir)).code).not.toBe(0)
  })

  it('model3d apply writes the batch and rejects a bad op with its index, reason and usage, writing nothing', async () => {
    const dir = tempDir()
    await cli(['model3d', 'create', '--out', 'room.glb', '--ops', writeOps(dir, FIRST)], dir)
    const before = readFileSync(join(dir, 'room.glb'))
    const bad = await cli(
      [
        'model3d',
        'apply',
        'room.glb',
        '--ops',
        writeOps(dir, [
          { op: 'remove', id: 'sun' },
          { op: 'set', id: 'box', params: { width: -1 } },
        ]),
      ],
      dir,
    )
    expect(bad.code).not.toBe(0)
    const error = bad.json()
    expect(error.message).toContain('op 1 (set) rejected')
    expect(error.detail.failures[0]).toMatchObject({
      index: 1,
      op: 'set',
      code: 'op_rejected',
      usage: `Usage: ${OP_USAGE.set}`,
    })
    expect(error.detail.batch).toEqual({ total: 2, applied: 0, failed: 1, skipped: 1 })
    expect(readFileSync(join(dir, 'room.glb')).equals(before)).toBe(true)
    const typo = await cli(
      ['model3d', 'apply', 'room.glb', '--ops', writeOps(dir, [{ op: 'remuve', id: 'sun' }])],
      dir,
    )
    expect(typo.json().detail.failures[0]).toMatchObject({
      code: 'unknown_op',
      did_you_mean: 'remove',
    })

    const good = await cli(
      [
        'model3d',
        'apply',
        'room.glb',
        '--ops',
        writeOps(dir, [
          { op: 'transform', id: 'box', position: [2, 0, 0] },
          { op: 'add', node: { kind: 'camera', camera: 'perspective', position: [0, 2, 6] } },
          { op: 'scene', background: '#203040' },
        ]),
      ],
      dir,
    )
    expect(good.code, good.stdout).toBe(0)
    expect(good.json().detail).toMatchObject({
      ops: 3,
      created: ['n5'],
      check: { warnings: 0, notes: 0 },
    })
    const doc = await SceneDoc.open(
      new Uint8Array(readFileSync(join(dir, 'room.glb'))),
      'room.glb',
      {
        buildRecipe: sceneRecipes.build!,
      },
    )
    expect(doc.scene.background).toBe('#203040')
    expect(doc.describe().find((n) => n.id === 'box')!.position).toEqual([2, 0, 0])
    doc.dispose()
    // a dry run writes nothing; a model comes in by file path
    const after = readFileSync(join(dir, 'room.glb'))
    const dry = await cli(
      [
        'model3d',
        'apply',
        'room.glb',
        '--dry-run',
        '--ops',
        writeOps(dir, [{ op: 'remove', id: 'box' }]),
      ],
      dir,
    )
    expect(dry.json().detail.removed).toEqual(['box'])
    expect(readFileSync(join(dir, 'room.glb')).equals(after)).toBe(true)
    const withModel = await cli(
      [
        'model3d',
        'apply',
        'room.glb',
        '--out',
        'two.glb',
        '--ops',
        writeOps(dir, [
          {
            op: 'add',
            id: 'copy',
            node: { kind: 'model', asset: 'empty.glb', position: [4, 0, 0] },
          },
        ]),
      ],
      dir,
    )
    // an empty GLB is no model: the error names the operation
    expect(withModel.code).not.toBe(0)
    expect(withModel.json().detail.failures[0]).toMatchObject({ index: 0, op: 'add' })
    expect(existsSync(join(dir, 'two.glb'))).toBe(false)
    const model = await cli(
      [
        'model3d',
        'apply',
        'room.glb',
        '--out',
        'two.glb',
        '--ops',
        writeOps(dir, [
          {
            op: 'add',
            id: 'copy',
            node: { kind: 'model', asset: 'room.glb', position: [4, 0, 0] },
          },
        ]),
      ],
      dir,
    )
    expect(model.code, model.stdout).toBe(0)
    expect(
      (await cli(['model3d', 'read', 'two.glb', '--node', 'copy'], dir)).json().detail.tree[0],
    ).toMatchObject({
      id: 'copy',
      kind: 'model',
      position: [4, 0, 0],
    })
  })

  it('model3d apply refuses a scene of a newer format and writes nothing', async () => {
    const dir = tempDir()
    await cli(['model3d', 'create', '--out', 'room.glb', '--ops', writeOps(dir, FIRST)], dir)
    const bytes = readFileSync(join(dir, 'room.glb'))
    const marker = '"format":"glad-scene3d","schema":1'
    const at = bytes.indexOf(marker, 0, 'latin1')
    expect(at).toBeGreaterThan(0)
    // same length, so the GLB's chunk sizes stay right
    bytes.write('9', at + marker.length - 1, 'latin1')
    writeFileSync(join(dir, 'future.glb'), bytes)
    const applied = await cli(
      ['model3d', 'apply', 'future.glb', '--ops', writeOps(dir, [{ op: 'remove', id: 'sun' }])],
      dir,
    )
    expect(applied.code).not.toBe(0)
    expect(applied.json()).toMatchObject({
      code: 'newer_format',
      detail: { format: 'glad-scene3d', file_schema: 9, app_schema: 1 },
    })
    expect(readFileSync(join(dir, 'future.glb')).equals(bytes)).toBe(true)
  })

  it('model3d apply on a file that is not GLB needs a .glb --out and leaves the file as it was', async () => {
    const dir = tempDir()
    const obj = join(dir, 'tri.obj')
    writeFileSync(obj, 'o tri\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
    const before = readFileSync(obj)
    const ops = writeOps(dir, [{ op: 'scene', background: '#203040' }])
    const inPlace = await cli(['model3d', 'apply', 'tri.obj', '--ops', ops], dir)
    expect(inPlace.code).not.toBe(0)
    expect(inPlace.json().message).toContain('a scene is saved as .glb')
    expect(readFileSync(obj).equals(before)).toBe(true)
    const asObj = await cli(['model3d', 'apply', 'tri.obj', '--ops', ops, '--out', 'b.obj'], dir)
    expect(asObj.code).not.toBe(0)
    expect(existsSync(join(dir, 'b.obj'))).toBe(false)
    const out = await cli(['model3d', 'apply', 'tri.obj', '--ops', ops, '--out', 'b.glb'], dir)
    expect(out.code, out.stdout).toBe(0)
    expect(readFileSync(obj).equals(before)).toBe(true)
    expect(readFileSync(join(dir, 'b.glb')).subarray(0, 4).toString('latin1')).toBe('glTF')
  })

  it('model3d check lists the findings in the shared check envelope', async () => {
    const dir = tempDir()
    await cli(
      [
        'model3d',
        'create',
        '--out',
        'low.glb',
        '--ops',
        writeOps(dir, [
          { op: 'add', id: 'box', node: { kind: 'primitive', shape: 'box', position: [0, -1, 0] } },
        ]),
      ],
      dir,
    )
    const check = await cli(['model3d', 'check', 'low.glb'], dir)
    expect(check.code).toBe(0)
    const detail = check.json().detail
    expect(detail.issues.map((i: { code: string }) => i.code)).toEqual([
      'below_ground',
      'no_light',
      'no_camera',
    ])
    expect(detail.issues[0]).toMatchObject({
      id: 'W1',
      level: 'warning',
      path: 'node box',
      ids: ['box'],
    })
    expect(detail.counts).toEqual({ error: 0, warning: 2, info: 1 })
    expect(detail.checks).toEqual([
      'below_ground',
      'floating',
      'overlap',
      'no_light',
      'no_camera',
      'triangles',
    ])
    writeFileSync(join(dir, 'broken.glb'), 'not a model')
    const broken = await cli(['model3d', 'check', 'broken.glb'], dir)
    expect(broken.json().detail.issues[0]).toMatchObject({ code: 'parse', level: 'error' })
  })

  it('model3d search finds library models and apply adds one; without the files the library is not installed', async () => {
    const dir = tempDir()
    const library = await injectLibrary()
    const found = await cli(
      ['model3d', 'search', 'chair', '--category', 'furniture', '--limit', '3'],
      dir,
    )
    expect(found.code, found.stdout).toBe(0)
    const results = found.json().detail.results
    expect(results).toHaveLength(3)
    expect(results.map((r: { id: string }) => r.id)).toContain(LIBRARY_CHAIR)
    expect(results[0]).toMatchObject({ category: 'furniture', size: expect.any(Array) })
    const human = await run(['model3d', 'search', 'chair', '--limit', '1'], { cwd: dir, env })
    expect(human.stdout).toContain('{"op":"add","node":{"kind":"model","library":"<id>"}}')
    // the op as shown is one design apply takes: its page included
    expect(human.stdout).toContain('{"op":"addModel3d","page":0,"src":"model:<id>"}')
    const added = await cli(
      [
        'model3d',
        'create',
        '--out',
        'lib.glb',
        '--ops',
        writeOps(dir, [{ op: 'add', id: 'c', node: { kind: 'model', library: LIBRARY_CHAIR } }]),
      ],
      dir,
    )
    expect(added.code, added.stdout).toBe(0)
    expect((await cli(['model3d', 'read', 'lib.glb'], dir)).json().detail).toMatchObject({
      nodes: 1,
      triangles: 12,
      tree: [{ id: 'c', kind: 'model' }],
    })
    // an id the catalogue does not have
    const unknown = await cli(
      [
        'model3d',
        'create',
        '--out',
        'bad.glb',
        '--ops',
        writeOps(
          dir,
          [{ op: 'add', node: { kind: 'model', library: 'no-such-model' } }],
          'bad.json',
        ),
      ],
      dir,
    )
    expect(unknown.json().detail.failures[0]).toMatchObject({ code: 'target_not_found' })
    expect(existsSync(join(dir, 'bad.glb'))).toBe(false)
    library.missing()
    const none = await cli(['model3d', 'search', 'chair'], dir)
    expect(none.code).not.toBe(0)
    expect(none.json().message).toContain('the model library is not installed')
    // a .glb file of one's own still goes in
    expect(none.json().suggestion).toContain('{"op":"addModel3d","page":0,"src":"<file>.glb"}')
    const noneAdd = await cli(
      [
        'model3d',
        'create',
        '--out',
        'none.glb',
        '--ops',
        writeOps(dir, [{ op: 'add', node: { kind: 'model', library: LIBRARY_CHAIR } }], 'n.json'),
      ],
      dir,
    )
    expect(noneAdd.json().detail.failures[0].message).toBe('the model library is not installed')
    library.restore()
  })

  it('guide 3d lists the topics and prints ops, recipe and gallery', async () => {
    const dir = tempDir()
    const all = await run(['guide', '3d'], { cwd: dir, env })
    expect(all.code).toBe(0)
    for (const topic of ['ops:', 'animation:', 'modelling:', 'recipe:', 'gallery:'])
      expect(all.stdout).toContain(topic)
    const ops = await run(['guide', '3d', 'ops'], { cwd: dir, env })
    const animation = await run(['guide', '3d', 'animation'], { cwd: dir, env })
    const modelling = await run(['guide', '3d', 'modelling'], { cwd: dir, env })
    expect(animation.code).toBe(0)
    expect(animation.stdout).toContain('scene clip')
    expect(modelling.stdout).toContain('{ tool: "extrude"')
    const texts = { ops: ops.stdout, animation: animation.stdout, modelling: modelling.stdout }
    const groupOf = (op: string) =>
      ANIMATION_OPS.includes(op) ? 'animation' : MODELLING_OPS.includes(op) ? 'modelling' : 'ops'
    for (const op of Object.keys(OP_USAGE)) {
      const usage = `${op} ${OP_USAGE[op as keyof typeof OP_USAGE]}`
      // each operation is in its own group's guide, and only there
      for (const [name, text] of Object.entries(texts))
        if (name === groupOf(op)) expect(text).toContain(usage)
        else expect(text).not.toContain(usage)
    }
    const group = await cli(['guide', '3d', 'animation'], dir)
    expect(group.json().detail.ops.map((e: { op: string }) => e.op)).toEqual(ANIMATION_OPS)
    const meshGroup = await cli(['guide', '3d', 'modelling'], dir)
    expect(meshGroup.json().detail.ops.map((e: { op: string }) => e.op)).toEqual(MODELLING_OPS)
    expect((await run(['guide', '3d', 'recipe'], { cwd: dir, env })).stdout).toContain(
      'A recipe is plain JSON',
    )
    expect((await run(['guide', '3d', 'gallery'], { cwd: dir, env })).stdout).toContain(
      'table: "Table"',
    )
    const op = await cli(['guide', '3d', 'material'], dir)
    expect(op.json().detail.schema.properties.material).toBeDefined()
    const json = await cli(['guide', '3d'], dir)
    expect(json.json().detail.ops).toHaveLength(Object.keys(OP_USAGE).length)
  })
})
