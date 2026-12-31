// SPDX-License-Identifier: Apache-2.0
// The SVG asset library for outside agents (docs/spec/ai.md, Outside agents, Library SVG
// assets): `svg assets` / svg_asset_search and `svg insert-asset` / svg_asset_insert, over a
// small library folder (GLADOFFICE_SVG_LIBRARY) and the checkout's samples.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { GroupNode } from '@gladoffice/svg/model/types'
import { defaultRegistry } from '../src/cli'
import { ensureDom } from '../src/dom'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { readGladFile, run, tempDir } from './helpers'

const LIBRARY = join(__dirname, 'fixtures', 'svg-library')
const CAT = 'animals-black-cat-flat-cut'
const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_SVG_LIBRARY: LIBRARY }
const cli = (argv: string[], cwd: string, over: NodeJS.ProcessEnv = env) =>
  run([...argv, '--json'], { cwd, env: over })
// the first design command loads the design engine
const T = 120_000

let readSvgFile: typeof import('@gladoffice/svg/io/svg-file').readSvgFile
beforeAll(async () => {
  await ensureDom()
  ;({ readSvgFile } = await import('@gladoffice/svg/io/svg-file'))
})

describe('svg assets', () => {
  it(
    'svg assets finds assets by words in another language',
    async () => {
      const dir = tempDir()
      // a Chinese word finds the English-named library asset through the lexicon
      const cat = await cli(['svg', 'assets', '猫'], dir)
      expect(cat.code, cat.stdout).toBe(0)
      const hit = cat.json().detail.assets[0]
      expect(hit).toMatchObject({ id: CAT, name: 'Black cat', style: 'flat-cut', aspect: 2 })
      expect(hit.animated).toBe(false)
      expect(existsSync(hit.bundle)).toBe(true)
      expect(JSON.parse(readFileSync(hit.bundle, 'utf8')).assets[CAT]).toContain('<svg')
      // names in the reader's language
      const french = await cli(['svg', 'assets', 'chat', '--lang', 'fr'], dir)
      expect(french.json().detail.assets[0]).toMatchObject({ id: CAT, name: 'Chat noir' })
      // a sample has a file of its own
      const ball = await cli(['svg', 'assets', 'bouncing', 'ball', '--limit', '1'], dir)
      const [sample] = ball.json().detail.assets
      expect(ball.json().detail.assets).toHaveLength(1)
      expect(sample).toMatchObject({ id: 'svg-bouncing-ball', animated: true })
      expect(readFileSync(sample.path, 'utf8')).toContain('<svg')
      const empty = await cli(['svg', 'assets'], dir)
      expect(empty.json().code).toBe('missing_argument')
      // no asset has every word: those with some of them
      const some = await cli(['svg', 'assets', 'cat', 'xylophonequartz'], dir)
      expect(some.json().detail.assets.map((h: { id: string }) => h.id)).toContain(CAT)
    },
    T,
  )

  it(
    "svg assets keeps the hits of one style or category, as the picker's filters do",
    async () => {
      const dir = tempDir()
      const ids = async (...flags: string[]) => {
        const r = await cli(['svg', 'assets', 'cat', ...flags], dir)
        expect(r.code, r.stdout).toBe(0)
        return (r.json().detail.assets as { id: string; category: string }[]).map((h) => h.id)
      }
      expect(await ids('--category', 'animals')).toContain(CAT)
      expect(await ids('--style', 'flat-cut', '--category', 'animals')).toContain(CAT)
      expect(await ids('--category', 'people')).not.toContain(CAT)
      expect(await ids('--style', 'pixel')).not.toContain(CAT)
      const wrong = await cli(['svg', 'assets', 'cat', '--style', 'oil'], dir)
      expect(wrong.json()).toMatchObject({ code: 'invalid_argument' })
      expect(wrong.json().message).toContain('flat-cut')
    },
    T,
  )

  it('svg assets without the library answers unavailable', async () => {
    const dir = tempDir()
    for (const argv of [
      ['svg', 'assets', 'cat'],
      ['svg', 'insert-asset', 'a.svg', '--asset', CAT],
    ]) {
      const r = await cli(argv, dir, { ...env, GLADOFFICE_SVG_LIBRARY: join(dir, 'nothing') })
      expect(r.code).toBe(4)
      expect(r.json()).toMatchObject({
        code: 'unavailable',
        detail: { needs: 'library:svg-assets' },
      })
    }
  })

  it(
    'svg insert-asset puts an asset into a drawing as one group',
    async () => {
      const dir = tempDir()
      const made = await cli(
        ['svg', 'create', '--out', 'd.svg', '--width', '100', '--height', '100'],
        dir,
      )
      expect(made.code, made.stdout).toBe(0)
      const r = await cli(['svg', 'insert-asset', 'd.svg', '--asset', CAT], dir)
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail).toMatchObject({ asset: CAT })
      const project = readSvgFile(readFileSync(join(dir, 'd.svg'), 'utf8'), 'd.svg').project
      expect(project.rootIds).toEqual([r.json().detail.id])
      const group = project.nodes[r.json().detail.id] as GroupNode
      expect(group).toMatchObject({ type: 'group', name: 'Black cat' })
      expect(group.children).toHaveLength(2)
      // centred, at most 80 % of the artboard: 200 × 100 into 100 × 100 is scaled by 0.4
      expect(group.transform).toMatchObject({ x: -50, y: 0, scaleX: 0.4, scaleY: 0.4 })
      // a design's fields are not a drawing's
      const wide = await cli(['svg', 'insert-asset', 'd.svg', '--asset', CAT, '--width', '9'], dir)
      expect(wide.json().code).toBe('invalid_argument')
    },
    T,
  )

  it(
    'svg insert-asset puts an asset into a design as a picture',
    async () => {
      const dir = tempDir()
      const made = await cli(['design', 'create', '--blank', '1000x800', '--out', 'p.glad'], dir)
      expect(made.code, made.stdout).toBe(0)
      const r = await cli(['svg', 'insert-asset', 'p.glad', '--asset', CAT, '--out', 'q.glad'], dir)
      expect(r.code, r.stdout).toBe(0)
      const doc = await readGladFile(join(dir, 'q.glad'))
      const el = doc.pages[0].elements.find((e: { id: string }) => e.id === r.json().detail.id)
      expect(el).toMatchObject({
        type: 'image',
        name: 'Black cat',
        width: 400,
        height: 200,
        x: 300,
        y: 300,
        naturalAspect: 2,
      })
      expect(el.src).toMatch(/^data:image\/svg\+xml;base64,/)
      // placed by its top left
      const placed = await cli(
        [
          'svg',
          'insert-asset',
          'q.glad',
          '--asset',
          CAT,
          '--x',
          '40',
          '--y',
          '60',
          '--width',
          '200',
        ],
        dir,
      )
      expect(placed.code, placed.stdout).toBe(0)
      const at = (await readGladFile(join(dir, 'q.glad'))).pages[0].elements.find(
        (e: { id: string }) => e.id === placed.json().detail.id,
      )
      expect(at).toMatchObject({ x: 40, y: 60, width: 200, height: 100 })
      // into an image element: its picture, cropped to the frame
      const ops = join(dir, 'ops.json')
      writeFileSync(
        ops,
        JSON.stringify([
          {
            op: 'addElement',
            page: 0,
            element: { id: 'photo', type: 'image', src: '', x: 0, y: 0, width: 300, height: 300 },
          },
        ]),
      )
      expect((await cli(['design', 'apply', 'q.glad', '--ops', ops], dir)).code).toBe(0)
      const fill = await cli(
        ['svg', 'insert-asset', 'q.glad', '--asset', CAT, '--id', 'photo'],
        dir,
      )
      expect(fill.code, fill.stdout).toBe(0)
      const filled = (await readGladFile(join(dir, 'q.glad'))).pages[0].elements.find(
        (e: { id: string }) => e.id === 'photo',
      )
      expect(filled).toMatchObject({ width: 300, naturalAspect: 2, cropScale: 1 })
      expect(filled.src).toMatch(/^data:image\/svg\+xml;base64,/)
      const missing = await cli(['svg', 'insert-asset', 'q.glad', '--asset', CAT, '--id', 'x'], dir)
      expect(missing.json().code).toBe('target_not_found')
      // an existing --out is not overwritten without --force
      const taken = await cli(
        ['svg', 'insert-asset', 'p.glad', '--asset', CAT, '--out', 'q.glad'],
        dir,
      )
      expect(taken.json().code).toBe('output_exists')
    },
    T,
  )

  it(
    'svg insert-asset --motion puts an asset into a design with its parts moving',
    async () => {
      const dir = tempDir()
      const id = 'people-walker-jacket-flat-cut'
      const svg = readFileSync(
        join(__dirname, '../../../tools/svg-assets/tests/fixtures', `${id}.svg`),
        'utf8',
      )
      const library = join(dir, 'library')
      mkdirSync(join(library, 'bundles'), { recursive: true })
      const { assets, ...head } = JSON.parse(readFileSync(join(LIBRARY, 'index.json'), 'utf8'))
      const walker = { ...assets[0], id, name: 'Walker', category: 'people', rig: 'humanoid-v1' }
      writeFileSync(join(library, 'index.json'), JSON.stringify({ ...head, assets: [walker] }))
      writeFileSync(
        join(library, 'bundles', 'people--flat-cut.json'),
        JSON.stringify({ assets: { [id]: svg } }),
      )
      const own = (argv: string[]) => cli(argv, dir, { ...env, GLADOFFICE_SVG_LIBRARY: library })
      const found = await own(['svg', 'assets', 'walker'])
      expect(found.json().detail.assets[0].motions).toContain('walk')
      await own(['design', 'create', '--blank', '1000x800', '--out', 'p.glad'])
      const insert = ['svg', 'insert-asset', 'p.glad', '--asset', id]
      const r = await own([...insert, '--motion', 'walk'])
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().detail.travel).toBeGreaterThan(0)
      const group = (await readGladFile(join(dir, 'p.glad'))).pages[0].elements.at(-1)
      expect(group).toMatchObject({ type: 'group', id: r.json().detail.id, name: 'Walker' })
      const thigh = group.children.find((c: { name: string }) => c.name === 'thigh-r')
      expect(thigh.animations[0]).toMatchObject({ effect: 'keyframes', trigger: 'loop' })
      const unknown = await own([...insert, '--motion', 'fly'])
      expect(unknown.json().code).toBe('target_not_found')
      expect(unknown.stdout).toContain('walk')
      const both = await own([...insert, '--motion', 'walk', '--id', 'photo'])
      expect(both.json().code).toBe('invalid_argument')
    },
    T,
  )

  it(
    'svg insert-asset refuses an unknown asset and another kind of file',
    async () => {
      const dir = tempDir()
      await cli(['svg', 'create', '--out', 'd.svg', '--width', '100', '--height', '100'], dir)
      const before = readFileSync(join(dir, 'd.svg'), 'utf8')
      const unknown = await cli(['svg', 'insert-asset', 'd.svg', '--asset', 'svg-nope'], dir)
      expect(unknown.code).not.toBe(0)
      expect(unknown.json()).toMatchObject({ code: 'target_not_found' })
      expect(unknown.json().message).toContain('svg_asset_search')
      expect(readFileSync(join(dir, 'd.svg'), 'utf8')).toBe(before)
      writeFileSync(join(dir, 'a.pptx'), 'x')
      const other = await cli(['svg', 'insert-asset', 'a.pptx', '--asset', CAT], dir)
      expect(other.json().code).toBe('invalid_argument')
      const none = await cli(['svg', 'insert-asset', 'd.svg'], dir)
      expect(none.json().code).toBe('missing_argument')
    },
    T,
  )
})

describe('svg asset tools over MCP', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({ cwd: dir, env, log: () => {} })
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
    return { isError: r.isError === true, json: () => JSON.parse(text) }
  }

  it(
    'svg_asset_search and svg_asset_insert find an asset and put it into a drawing',
    async () => {
      const found = await call('svg_asset_search', { query: 'chat', lang: 'fr', limit: 3 })
      expect(found.isError).toBe(false)
      expect(found.json().detail.assets[0]).toMatchObject({ id: CAT, name: 'Chat noir' })
      await call('svg_create', { out: 'm.svg', width: 400, height: 300 })
      const put = await call('svg_asset_insert', { file: 'm.svg', asset: CAT })
      expect(put.isError).toBe(false)
      expect(put.json().detail.asset).toBe(CAT)
      const bad = await call('svg_asset_insert', { file: 'm.svg', asset: 'svg-nope' })
      expect(bad.isError).toBe(true)
      expect(JSON.stringify(bad.json())).toContain('svg_asset_search')
    },
    T,
  )
})
