// SPDX-License-Identifier: Apache-2.0
// A 3D scene workflow over the real MCP server, as an outside agent drives it
// (docs/spec/scene3d.md, AI and outside agents).
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, runJson, type McpContext } from '../src/mcp/run'
import { loadCatalog } from '../src/commands/guide-run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'
import { injectLibrary, injectRecipes, LIBRARY_CHAIR } from './scene-helpers'

// the 3D tools are there with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

describe('mcp scene workflow', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    injectRecipes()
    await injectLibrary()
    dir = tempDir()
    ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    const text = content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: r.isError === true, text, json: () => JSON.parse(text) }
  }
  const ok = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args)
    expect(r.isError, `${name}: ${r.text}`).toBe(false)
    return r.json()
  }

  it('mcp scene tools: create, read, apply, check and guide over the protocol', async () => {
    expect(client.getInstructions()).toContain(
      'model3d_read → guide("3d", "ops") → model3d_apply → model3d_check',
    )
    const scene = join(dir, 'room.glb')
    const created = await ok('model3d_create', {
      out: scene,
      ops: [
        { op: 'add', id: 'table', node: { kind: 'recipe', recipe: 'table', params: { width: 2 } } },
        {
          op: 'add',
          id: 'cube',
          node: { kind: 'primitive', shape: 'box', position: [0, -0.5, 3] },
        },
      ],
    })
    expect(created.detail.created).toEqual(['table', 'cube'])
    const read = await ok('model3d_read', { file: scene })
    expect(read.detail.tree.map((n: { id: string }) => n.id)).toEqual(['table', 'cube'])
    expect(read.detail.tree[0]).toMatchObject({ recipe: 'Table', params: { width: 2 } })

    const check = await ok('model3d_check', { file: scene })
    expect(check.detail.issues.map((i: { code: string }) => i.code)).toEqual([
      'below_ground',
      'no_light',
      'no_camera',
    ])

    // a rejected op names its index, reason and usage, and nothing is written
    const bad = await call('model3d_apply', {
      file: scene,
      ops: [
        { op: 'transform', id: 'cube', position: [0, 0, 3] },
        { op: 'transform', id: 'cubee', position: [0, 0, 3] },
      ],
    })
    expect(bad.isError).toBe(true)
    expect(bad.json().detail.failures[0]).toMatchObject({
      index: 1,
      code: 'target_not_found',
      did_you_mean: 'cube',
      usage: expect.stringContaining("op: 'transform'"),
    })
    await ok('model3d_apply', {
      file: scene,
      ops: [
        { op: 'transform', id: 'cube', position: [0, 0, 3] },
        { op: 'add', node: { kind: 'light', light: 'directional' } },
        { op: 'add', node: { kind: 'camera', camera: 'perspective', position: [0, 2, 6] } },
      ],
    })
    expect((await ok('model3d_check', { file: scene })).detail.issues).toEqual([])

    const out = join(dir, 'copy.glb')
    await ok('model3d_apply', { file: scene, out, ops: [{ op: 'remove', id: 'cube' }] })
    expect(existsSync(out)).toBe(true)
    expect((await ok('model3d_read', { file: out, limit: 1 })).detail).toMatchObject({
      nodes: 3,
      more: 2,
    })

    // animation: keys through model3d_apply, read back compactly and in full
    await ok('model3d_apply', {
      file: out,
      ops: [
        { op: 'duration', seconds: 2 },
        { op: 'key', id: 'table', property: 'position', time: 0, value: [0, 0, 0] },
        { op: 'key', id: 'table', property: 'position', time: 2, value: [2, 0, 0] },
      ],
    })
    expect((await ok('model3d_read', { file: out })).detail.animation).toEqual({
      duration: 2,
      fps: 30,
      tracks: [{ id: 'table', property: 'position', keys: 2, from: 0, to: 2 }],
    })
    const keys = await ok('model3d_read', { file: out, keys: 'table' })
    expect(keys.detail.animation.tracks[0].keys).toHaveLength(2)
    // a library model: search, then an add by its id
    const found = await ok('model3d_library_search', { query: 'chair', limit: 5 })
    expect(found.detail.results.map((r: { id: string }) => r.id)).toContain(LIBRARY_CHAIR)
    const added = await ok('model3d_apply', {
      file: out,
      ops: [{ op: 'add', id: 'chair', node: { kind: 'model', library: LIBRARY_CHAIR } }],
    })
    expect(added.detail.created).toEqual(['chair'])

    const animation = await call('guide', { domain: '3d', topic: 'animation' })
    expect(animation.text).toContain('key {')

    const guide = await call('guide', { domain: '3d', topic: 'ops' })
    expect(guide.isError).toBe(false)
    expect(guide.text).toContain('transform')
    const gallery = await call('guide', { domain: '3d', topic: 'gallery' })
    expect(gallery.text).toContain('table: "Table"')
    const resource = await client.readResource({ uri: 'gladoffice://guide/3d' })
    expect(JSON.stringify(resource.contents)).toContain('material')
  })

  it('model3d_apply advertises its ops without their names and the guide lists them', async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === 'model3d_apply')!
    const ops = (tool.inputSchema.properties as Record<string, Record<string, any>>).ops!
    expect(ops.type).toBe('array')
    expect(ops.items.required).toEqual(['op'])
    const guide = await runJson(['guide', '3d', '--json'], ctx)
    const listed = guide.ok!.detail!.ops as { op: string; available?: false }[]
    const callable = listed.filter((o) => o.available !== false).map((o) => o.op)
    expect(ops.items.properties.op).toEqual({ type: 'string' })
    expect(callable).toEqual(
      (await loadCatalog('3d')).ops.filter((o) => o.available !== false).map((o) => o.op),
    )
    const group = (guide.ok!.detail!.groups as { name: string }[])[0]!.name
    const text = await call('guide', { domain: '3d', topic: group })
    expect(text.isError).toBe(false)
    expect(text.text.length).toBeGreaterThan(100)
    expect(tool.description).toContain('guide("3d", <group>)')
  })
})
