// SPDX-License-Identifier: Apache-2.0
// Op batches on every apply domain, CLI and MCP (docs/spec/agent-editors.md, Op batches).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { camelCase, snakeCase } from '@gladoffice/platform/op-catalog'
import { defaultRegistry } from '../src/cli'
import { GUIDE_DOMAINS } from '../src/commands/guide'
import { loadCatalog } from '../src/commands/guide-run'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { resolveTools } from '../src/mcp/tools'
import { readGladFile, run, tempDir, writeMinimalPdf } from './helpers'
import { injectRecipes } from './scene-helpers'

// every apply domain, the 3D one included (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const registry = defaultRegistry(true, true)
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env, registry })

interface Case {
  domain: string
  tool: string
  /** a fresh file to edit, in `dir` */
  make: (dir: string) => Promise<string>
  /** an op that applies and leaves `mark` where read can see it */
  good: (mark: string) => Record<string, unknown>
  /** an op the domain rejects when it runs */
  bad: Record<string, unknown>
  /** what the file holds now, as text to search for marks */
  seen: (file: string, dir: string) => Promise<string>
  /** how many good ops the file shows, where marks cannot be read back */
  goods?: (file: string, dir: string) => Promise<number>
}

const readJson =
  (domain: string, extra: string[] = []) =>
  async (file: string, dir: string) =>
    JSON.stringify((await cli([domain, 'read', file, ...extra], dir)).json().detail)
const fileText = async (file: string) => readFileSync(file, 'utf8')

async function made(argv: string[], dir: string, out: string): Promise<string> {
  const r = await cli([...argv, '--out', out], dir)
  expect(r.code, r.stdout).toBe(0)
  return join(dir, out)
}

const CASES: Case[] = [
  {
    domain: 'docs',
    tool: 'docs_apply',
    make: async (dir) => {
      writeFileSync(join(dir, 'a.md'), '# Title\n\nword0 word2 word4\n')
      return made(['create', '--type', 'docx', '--from', 'a.md'], dir, 'a.docx')
    },
    good: (mark) => ({ op: 'findReplace', find: mark.replace('mark', 'word'), replace: mark }),
    bad: { op: 'deleteBlocks', target: { blockIndexes: [999] } },
    seen: readJson('docs', ['--full']),
  },
  {
    domain: 'sheet',
    tool: 'sheet_apply',
    make: async (dir) => {
      writeFileSync(join(dir, 'table.json'), JSON.stringify([['item'], ['Apple']]))
      return made(['create', '--type', 'xlsx', '--from', 'table.json'], dir, 'book.xlsx')
    },
    good: (mark) => ({
      op: 'setCell',
      sheet: 'table',
      address: `C${Number(mark.at(-1)) + 1}`,
      value: mark,
    }),
    bad: { op: 'setCell', sheet: 'Nope', address: 'A1', value: 'x' },
    seen: readJson('sheet', ['--range', 'C1:C9']),
  },
  {
    domain: 'slides',
    tool: 'slides_apply',
    make: async (dir) => {
      writeFileSync(join(dir, 'c.json'), JSON.stringify([textbox(0, 'Hello')]))
      return made(['create', '--type', 'pptx', '--ops', 'c.json'], dir, 'deck.pptx')
    },
    good: (mark) => textbox(0, mark),
    bad: textbox(7, 'nope'),
    seen: readJson('slides', ['--full']),
  },
  {
    domain: 'design',
    tool: 'design_apply',
    make: (dir) => made(['design', 'create', '--blank', '794x1123'], dir, 'd.glad'),
    good: (mark) => ({ op: 'addElement', page: 0, element: { type: 'text', text: mark } }),
    bad: { op: 'addElement', page: 9, element: { type: 'text', text: 'nope' } },
    seen: async (file) => JSON.stringify(await readGladFile(file)),
  },
  {
    domain: 'text',
    tool: 'text_apply',
    make: async (dir) => {
      writeFileSync(join(dir, 'a.txt'), 'word0\nword2\nword4\n')
      return join(dir, 'a.txt')
    },
    good: (mark) => ({ op: 'replaceText', find: mark.replace('mark', 'word'), replace: mark }),
    bad: { op: 'replaceText', find: 'absent', replace: 'x' },
    seen: fileText,
  },
  {
    domain: 'subtitles',
    tool: 'subtitles_apply',
    make: async (dir) => {
      writeFileSync(join(dir, 'a.srt'), '1\n00:00:01,000 --> 00:00:02,000\nHello\n')
      return join(dir, 'a.srt')
    },
    good: (mark) => ({ op: 'addCue', start: 3, end: 4, text: mark }),
    bad: { op: 'setCue', id: 99, text: 'x' },
    seen: fileText,
  },
  {
    domain: 'music',
    tool: 'music_apply',
    make: (dir) => made(['music', 'create'], dir, 's.gladmusic'),
    good: (mark) => ({ op: 'addTrack', role: 'bass', name: mark }),
    bad: { op: 'setTrackName', track: 'ghost', name: 'x' },
    seen: fileText,
  },
  {
    domain: 'audio',
    tool: 'audio_apply',
    make: async (dir) => {
      writeFileSync(join(dir, 'a.wav'), writeWav([new Float32Array(8000)], 8000))
      return join(dir, 'a.wav')
    },
    // a file saves as the mix, so a good op shows as one more second
    good: () => ({ op: 'join', file: second }),
    bad: { op: 'setTrack', track: 't9', name: 'x' },
    seen: readJson('audio'),
    goods: async (file, dir) => (await cli(['audio', 'read', file], dir)).json().detail.seconds - 1,
  },
  {
    domain: 'svg',
    tool: 'svg_apply',
    make: (dir) => made(['svg', 'create', '--width', '200', '--height', '100'], dir, 'd.svg'),
    good: (mark) => ({ op: 'addRect', id: mark, x: 1, y: 1, width: 10, height: 10 }),
    bad: { op: 'rename', id: 'ghost', name: 'x' },
    seen: fileText,
  },
  {
    domain: 'image',
    tool: 'image_apply',
    make: async (dir) => {
      const p = new PNG({ width: 8, height: 8 })
      p.data.fill(255)
      writeFileSync(join(dir, 'a.png'), PNG.sync.write(p))
      // a PSD keeps the layers the marks name
      return made(
        ['image', 'apply', 'a.png', '--ops', opsAt(dir, 'init', [{ op: 'invertColors' }])],
        dir,
        'a.psd',
      )
    },
    good: (mark) => ({ op: 'addLayer', name: mark }),
    bad: { op: 'nope_a' },
    seen: readJson('image'),
  },
  {
    domain: 'model3d',
    tool: 'model3d_apply',
    make: (dir) => made(['model3d', 'create'], dir, 'room.glb'),
    good: (mark) => ({ op: 'add', id: mark, node: { kind: 'primitive', shape: 'box' } }),
    bad: { op: 'remove', id: 'ghost' },
    seen: readJson('model3d'),
  },
  {
    domain: 'pdf',
    tool: 'pdf_apply',
    make: async (dir) =>
      writeMinimalPdf(join(dir, 'six.pdf'), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']),
    // a good op turns the page after its mark's number to landscape
    good: (mark) => ({
      op: 'pdf_pages_rotate',
      pages: [Number(mark.at(-1)) + 1],
      quarterTurns: 1,
    }),
    bad: { op: 'pdf_pages_delete', pages: [99] },
    seen: readJson('pdf'),
    goods: async (file, dir) =>
      (
        (await cli(['pdf', 'read', file], dir)).json().detail.pages_read as {
          width_pt: number
          height_pt: number
        }[]
      ).filter((p) => p.width_pt > p.height_pt).length,
  },
]

function textbox(slide: number, text: string) {
  return {
    op: 'addElement',
    target: { slide },
    kind: 'textbox',
    offset: { x: 914400, y: 914400, cx: 3657600, cy: 914400 },
    paragraphs: [{ runs: [{ text }] }],
  }
}

function opsAt(dir: string, name: string, ops: unknown[]): string {
  const path = join(dir, `${name}.json`)
  writeFileSync(path, JSON.stringify(ops))
  return path
}

/** good ops at 0, 2 and 4 (one at 4 only for the two-bad batch), the bad ones between */
const oneBad = (c: Case) => [c.good('mark0'), c.bad, c.good('mark2')]
const twoBad = (c: Case) => [
  c.good('mark0'),
  c.bad,
  c.good('mark2'),
  { op: 'nope_b' },
  c.good('mark4'),
]

/** how many of the good ops (marks 0, 2, 4) the file shows */
async function goods(c: Case, file: string, dir: string): Promise<number> {
  if (c.goods) return c.goods(file, dir)
  const text = await c.seen(file, dir)
  return ['mark0', 'mark2', 'mark4'].filter((m) => text.includes(m)).length
}

let ctx: McpContext
let client: Client
let mcpDir: string
/** a second of silence that audio's good op joins */
let second: string

beforeAll(async () => {
  injectRecipes()
  mcpDir = tempDir()
  second = join(mcpDir, 'second.wav')
  writeFileSync(second, writeWav([new Float32Array(8000)], 8000))
  ctx = createContext({ cwd: mcpDir, env, log: () => {} })
  const server = await createMcpServer(ctx, { registry, with3d: true, withSvg: true })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'batch-domains', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args })
  // the envelope is always the first block, and the structured content (agent-connector.md)
  const envelope = (r.content as { type: string; text?: string }[])[0]?.text ?? ''
  expect(JSON.parse(envelope)).toEqual(r.structuredContent)
  return { isError: r.isError === true, json: () => JSON.parse(envelope) }
}

it('every domain catalogue uses camelCase op names with the PDF prefix exception', async () => {
  const invalid = []
  for (const domain of new Set([...GUIDE_DOMAINS, '3d', 'svg'] as const)) {
    const { ops } = await loadCatalog(domain)
    const naming = domain === 'pdf' ? /^pdf_[a-z]+(?:_[a-z]+)*$/ : /^[a-z][a-zA-Z0-9]*$/
    invalid.push(...ops.filter(({ op }) => !naming.test(op)).map(({ op }) => `${domain}: ${op}`))
  }
  expect(invalid).toEqual([])
}, 120_000)

it.each([
  ['music', 'add_track', 'addTrack'],
  ['sheet', 'set_cell', 'setCell'],
])('%s apply runs %s and reports %s as its canonical name', async (domain, sent, op) => {
  const c = CASES.find((entry) => entry.domain === domain)!
  const dir = tempDir()
  const file = await c.make(dir)
  const legacy = { ...c.good('mark0'), op: sent }
  const r = await cli([domain, 'apply', file, '--ops', opsAt(dir, 'legacy', [legacy])], dir)
  expect(r.code, r.stdout).toBe(0)
  expect(r.json().detail.aliased).toEqual([{ index: 0, sent, op }])
  expect(await goods(c, file, dir)).toBe(1)

  const viaMcp = await call(c.tool, { file, ops: [{ ...c.good('mark2'), op: sent }] })
  expect(viaMcp.isError, JSON.stringify(viaMcp.json())).toBe(false)
  expect(viaMcp.json().detail.aliased).toEqual([{ index: 0, sent, op }])
  expect(await goods(c, file, dir)).toBe(2)
})

describe.each(CASES)('$domain apply batches', (c) => {
  it(`${c.domain} apply reads the ops from a file on the CLI and from ops_file over MCP`, async () => {
    const dir = tempDir()
    const file = await c.make(dir)
    const r = await cli(
      [c.domain, 'apply', file, '--ops', opsAt(dir, 'ok', [c.good('mark0')])],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().status).toBe('ok')
    const viaMcp = await call(c.tool, { file, ops_file: opsAt(dir, 'ok2', [c.good('mark2')]) })
    expect(viaMcp.isError, JSON.stringify(viaMcp.json())).toBe(false)
    expect(await goods(c, file, dir)).toBe(2)
  })

  it(`${c.domain} apply best-effort applies the ops around a bad one and lists it for retry`, async () => {
    // these stop at the bad one (batch-in-order.test.ts)
    const stops = ['image', 'audio'].includes(c.domain)
    const batch = { total: 3, applied: stops ? 1 : 2, failed: 1, skipped: stops ? 1 : 0 }
    const retry = stops ? [1, 2] : [1]
    const dir = tempDir()
    const file = await c.make(dir)
    const r = await cli(
      [c.domain, 'apply', file, '--ops', opsAt(dir, 'ops', oneBad(c)), '--mode', 'best-effort'],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const out = r.json()
    expect(out.status).toBe('partial')
    expect(out.detail.batch).toEqual(batch)
    expect(out.detail.failures).toHaveLength(1)
    expect(out.detail.failures[0]).toMatchObject({ index: 1, op: c.bad.op })
    expect(typeof out.detail.failures[0].code).toBe('string')
    expect(typeof out.detail.failures[0].message).toBe('string')
    expect(out.detail.retry.indexes).toEqual(retry)
    expect(await goods(c, file, dir)).toBe(batch.applied)
    // the same over MCP, with mode
    const again = await c.make(tempDir())
    const viaMcp = await call(c.tool, {
      file: again,
      ops_file: opsAt(dir, 'ops2', oneBad(c)),
      mode: 'best-effort',
    })
    expect(viaMcp.isError).toBe(false)
    expect(viaMcp.json().status).toBe('partial')
    expect(viaMcp.json().detail.retry.indexes).toEqual(retry)
  })

  it(`${c.domain} apply dry run reports both bad ops at once`, async () => {
    const dir = tempDir()
    const file = await c.make(dir)
    const before = readFileSync(file)
    const r = await cli(
      [c.domain, 'apply', file, '--ops', opsAt(dir, 'ops', twoBad(c)), '--dry-run'],
      dir,
    )
    expect(r.code).toBe(1)
    const out = r.json()
    expect(out.detail.failures.map((f: { index: number }) => f.index)).toEqual([1, 3])
    expect(out.detail.batch).toEqual({ total: 5, applied: 0, failed: 2, skipped: 3 })
    expect(out.message).toMatch(/^2 ops rejected, nothing written; /)
    expect(out.suggestion).toContain('--mode best-effort')
    expect(out.suggestion).not.toContain('whole batch')
    expect(readFileSync(file).equals(before)).toBe(true)
  })

  it(`${c.domain} apply strict reports both bad ops and writes nothing`, async () => {
    const dir = tempDir()
    const file = await c.make(dir)
    const before = readFileSync(file)
    const viaMcp = await call(c.tool, { file, ops: twoBad(c) })
    expect(viaMcp.isError).toBe(true)
    const out = viaMcp.json()
    expect(out.detail.failures.map((f: { index: number }) => f.index)).toEqual([1, 3])
    // MCP words the short flag as the tool's own parameter
    expect(out.suggestion).toContain('mode: "best-effort"')
    expect(readFileSync(file).equals(before)).toBe(true)
  })
})

/** another spelling of `name` the alias layer reads as it: the other casing, or a capital first letter */
const otherCasing = (name: string) =>
  name.includes('_')
    ? camelCase(name)
    : /[A-Z]/.test(name)
      ? snakeCase(name)
      : `${name[0]!.toUpperCase()}${name.slice(1)}`

/** the reason of a failure, under the name the envelope gives it */
const reasonOf = (f: { code?: string; reason?: string }) => f.code ?? f.reason

it.each(['create_docx', 'design_create', 'music_create', 'merge'])(
  '%s refuses unknown options',
  async (name) => {
    const r = await call(name, { outt: 'file' })
    expect(r.json()).toMatchObject({ code: 'unknown_parameter', detail: { unknown: ['outt'] } })
  },
)

it('create_xlsx names ignored sheet fields over MCP', async () => {
  const r = await call('create_xlsx', {
    data: { sheets: [{ name: 'Log', rows: [[1]], colWidths: [12] }] },
    out: join(mcpDir, 'log.xlsx'),
  })
  expect(r.json().warnings).toMatchObject([
    { code: 'unknown_field', message: expect.stringContaining('sheets[0].colWidths') },
  ])
})

it.each(CASES.filter((c) => ['audio', 'image'].includes(c.domain)))(
  '$domain names fields beside ops',
  async (c) => {
    const dir = tempDir()
    const file = await c.make(dir)
    const path = join(dir, 'batch.json')
    writeFileSync(path, JSON.stringify({ ops: [c.good('mark0')], extra: true }))
    const r = await cli([c.domain, 'apply', file, '--ops', path], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toContainEqual(
      expect.objectContaining({ code: 'unknown_field', message: expect.stringContaining('extra') }),
    )
  },
)

describe.each(CASES)('$domain op aliases and unknown fields', (c) => {
  it(`${c.domain} apply accepts the other casing of an op name and answers the canonical name`, async () => {
    const dir = tempDir()
    const file = await c.make(dir)
    const good = c.good('mark0')
    const sent = otherCasing(good.op as string)
    expect(sent).not.toBe(good.op)
    const r = await cli(
      [c.domain, 'apply', file, '--ops', opsAt(dir, 'ops', [{ ...good, op: sent }])],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.aliased).toEqual([{ index: 0, sent, op: good.op }])
    // records and failures name the op as the catalogue does
    expect(JSON.stringify(r.json().detail.records ?? [])).not.toContain(`"${sent}"`)
    expect(await goods(c, file, dir)).toBe(1)
  })

  it(`${c.domain} apply refuses an unknown field with unknown_field, field and did_you_mean`, async () => {
    const dir = tempDir()
    const file = await c.make(dir)
    const before = readFileSync(file)
    const good = c.good('mark0')
    const key = Object.keys(good).find((k) => k !== 'op')!
    const viaMcp = await call(c.tool, { file, ops: [{ ...good, [`${key}x`]: good[key] }] })
    expect(viaMcp.isError, JSON.stringify(viaMcp.json())).toBe(true)
    const failure = viaMcp.json().detail.failures[0]
    expect(reasonOf(failure)).toBe('unknown_field')
    expect(failure).toMatchObject({ index: 0, field: `${key}x`, did_you_mean: key })
    expect(readFileSync(file).equals(before)).toBe(true)
  })
})

describe('MCP apply parameters', () => {
  it('every MCP apply tool takes ops_file and mode', () => {
    const applies = resolveTools(registry, true, true).filter((t) => t.verb === 'apply')
    expect(applies.map((t) => t.name).sort()).toEqual(CASES.map((c) => c.tool).sort())
    for (const tool of applies) {
      const keys = tool.params.map((p) => p.key)
      expect(keys, tool.name).toEqual(expect.arrayContaining(['ops', 'ops_file', 'mode']))
      expect(tool.params.find((p) => p.key === 'mode')!.choices).toEqual(['strict', 'best-effort'])
      expect(tool.params.find((p) => p.key === 'ops')!.required).toBe(false)
    }
  })

  it('ops and ops_file together are refused before anything runs', async () => {
    const dir = tempDir()
    const file = await CASES[4]!.make(dir)
    const before = readFileSync(file)
    const both = await call('text_apply', {
      file,
      ops: [{ op: 'replaceText', find: 'word0', replace: 'x' }],
      ops_file: opsAt(dir, 'ops', [{ op: 'replaceText', find: 'word2', replace: 'y' }]),
    })
    expect(both.isError).toBe(true)
    expect(both.json().code).toBe('invalid_argument')
    const stdin = await call('text_apply', { file, ops_file: '-' })
    expect(stdin.isError).toBe(true)
    expect(stdin.json().code).toBe('invalid_argument')
    expect(readFileSync(file).equals(before)).toBe(true)
  })

  it('a rejection suggests best-effort instead of resending the whole batch', async () => {
    const dir = tempDir()
    const file = await CASES[4]!.make(dir)
    const r = await cli(
      [
        'text',
        'apply',
        file,
        '--ops',
        opsAt(dir, 'ops', [{ op: 'replaceText', find: 'absent', replace: 'x' }]),
      ],
      dir,
    )
    expect(r.json().suggestion).toContain('--mode best-effort')
    expect(r.json().suggestion).not.toContain('whole batch')
  })
})
