// SPDX-License-Identifier: Apache-2.0
// The 3D scene domain of the CLI (docs/spec/scene3d.md, AI and outside agents).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { OP_USAGE, SceneDoc } from '../../scene3d-core/src/doc/index'
import { sceneRecipes } from '../src/formats/scene'
import { run, tempDir } from './helpers'
import { injectRecipes } from './scene-helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const ANIMATION_OPS = ['key', 'unkey', 'retime', 'clip', 'clipRemove', 'duration']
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
  it('scene_create writes a GLB that scene_read reads back', async () => {
    const dir = tempDir()
    const created = await cli(
      ['scene', 'create', '--out', 'room.glb', '--ops', writeOps(dir, FIRST)],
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
    const read = await cli(['scene', 'read', 'room.glb'], dir)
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
    const human = await run(['scene', 'read', 'room.glb'], { cwd: dir, env })
    expect(human.stdout).toContain('room.glb: 4 node(s)')
    expect(human.stdout).toMatch(/box primitive box "Box"\s+at 1,0,-1\s+rot 0,45,0/)
    // an empty scene, and no overwriting without force
    expect((await cli(['scene', 'create', '--out', 'empty.glb'], dir)).json().detail.nodes).toBe(0)
    expect((await cli(['scene', 'create', '--out', 'room.glb'], dir)).code).not.toBe(0)
    expect((await cli(['scene', 'create', '--out', 'room.obj'], dir)).code).not.toBe(0)
  })

  it('scene apply writes the batch and rejects a bad op with its index, reason and usage, writing nothing', async () => {
    const dir = tempDir()
    await cli(['scene', 'create', '--out', 'room.glb', '--ops', writeOps(dir, FIRST)], dir)
    const before = readFileSync(join(dir, 'room.glb'))
    const bad = await cli(
      [
        'scene',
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
      reason: 'op_rejected',
      usage: `Usage: ${OP_USAGE.set}`,
    })
    expect(error.detail.batch).toEqual({ total: 2, applied: 0, failed: 1, skipped: 0 })
    expect(readFileSync(join(dir, 'room.glb')).equals(before)).toBe(true)
    const typo = await cli(
      ['scene', 'apply', 'room.glb', '--ops', writeOps(dir, [{ op: 'remuve', id: 'sun' }])],
      dir,
    )
    expect(typo.json().detail.failures[0]).toMatchObject({
      reason: 'unknown_op',
      did_you_mean: 'remove',
    })

    const good = await cli(
      [
        'scene',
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
        'scene',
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
        'scene',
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
        'scene',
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
      (await cli(['scene', 'read', 'two.glb', '--node', 'copy'], dir)).json().detail.tree[0],
    ).toMatchObject({
      id: 'copy',
      kind: 'model',
      position: [4, 0, 0],
    })
  })

  it('scene check lists the findings in the shared check envelope', async () => {
    const dir = tempDir()
    await cli(
      [
        'scene',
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
    const check = await cli(['scene', 'check', 'low.glb'], dir)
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
    expect(detail.checks).toEqual(['below_ground', 'overlap', 'no_light', 'no_camera', 'triangles'])
    writeFileSync(join(dir, 'broken.glb'), 'not a model')
    const broken = await cli(['scene', 'check', 'broken.glb'], dir)
    expect(broken.json().detail.issues[0]).toMatchObject({ code: 'parse', level: 'error' })
  })

  it('guide scene lists the topics and prints ops, recipe and gallery', async () => {
    const dir = tempDir()
    const all = await run(['guide', 'scene'], { cwd: dir, env })
    expect(all.code).toBe(0)
    for (const topic of ['ops:', 'animation:', 'recipe:', 'gallery:'])
      expect(all.stdout).toContain(topic)
    const ops = await run(['guide', 'scene', 'ops'], { cwd: dir, env })
    const animation = await run(['guide', 'scene', 'animation'], { cwd: dir, env })
    expect(animation.code).toBe(0)
    expect(animation.stdout).toContain('scene clip')
    for (const op of Object.keys(OP_USAGE)) {
      const usage = `${op} ${OP_USAGE[op as keyof typeof OP_USAGE]}`
      // each operation is in its own group's guide
      expect(ANIMATION_OPS.includes(op) ? animation.stdout : ops.stdout).toContain(usage)
      expect(ANIMATION_OPS.includes(op) ? ops.stdout : animation.stdout).not.toContain(usage)
    }
    const group = await cli(['guide', 'scene', 'animation'], dir)
    expect(group.json().detail.ops.map((e: { op: string }) => e.op)).toEqual(ANIMATION_OPS)
    expect((await run(['guide', 'scene', 'recipe'], { cwd: dir, env })).stdout).toContain(
      'A recipe is plain JSON',
    )
    expect((await run(['guide', 'scene', 'gallery'], { cwd: dir, env })).stdout).toContain(
      'table: "Table"',
    )
    const op = await cli(['guide', 'scene', 'material'], dir)
    expect(op.json().detail.schema.properties.material).toBeDefined()
    const json = await cli(['guide', 'scene'], dir)
    expect(json.json().detail.ops).toHaveLength(Object.keys(OP_USAGE).length)
  })
})
