// SPDX-License-Identifier: Apache-2.0
// What each start of the built CLI loads (docs/spec/agent-connector.md#startup): the browser
// starts bridge-host per connection and a harness starts the MCP server per session, so
// these paths, and --version, run from the entry chunk without any engine chunk.
import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const here = resolve(__dirname, '..')
const bin = join(here, 'bin', 'gladoffice')
const dist = join(here, 'dist')
const work = mkdtempSync(join(tmpdir(), 'gladoffice-startup-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))

/** Inputs that make a chunk an engine chunk: the engines and the CLI's format adapters. */
const ENGINE_INPUT =
  /(^|\/)((docx-engine|pptx-engine|pptx-render|pptx-ops|xlsx-gateway|xlsx-wasm|pdf2docx|music-core|scene3d-core|markdown-docx|docs-core)\/src\/|src\/formats\/|node_modules\/(@embedpdf|pdf-lib|jszip|@tiptap|katex|three)\/)/

/** dist chunk file name -> whether it holds engine code (from dist/build-meta.json). */
let engineChunk: Map<string, boolean>
/** dist chunk file name -> the engine inputs it holds, for messages. */
let chunkInputs: Map<string, string[]>

beforeAll(() => {
  // bin/gladoffice builds dist/ in a checkout when it is missing or stale
  const built = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' })
  expect(built.status, built.stderr).toBe(0)
  const meta = JSON.parse(readFileSync(join(dist, 'build-meta.json'), 'utf8')) as {
    outputs: Record<string, { inputs: Record<string, unknown> }>
  }
  engineChunk = new Map()
  chunkInputs = new Map()
  for (const [out, { inputs }] of Object.entries(meta.outputs)) {
    if (!out.endsWith('.mjs')) continue
    const engines = Object.keys(inputs).filter((i) => ENGINE_INPUT.test(i))
    engineChunk.set(basename(out), engines.length > 0)
    chunkInputs.set(basename(out), engines)
  }
  // module hooks that log every loaded file, and the peak memory at exit
  writeFileSync(
    join(work, 'hooks.mjs'),
    `import { appendFileSync } from 'node:fs'
export async function load(url, context, next) {
  if (process.env.STARTUP_LOG) appendFileSync(process.env.STARTUP_LOG, 'url ' + url + '\\n')
  return next(url, context)
}
`,
  )
  writeFileSync(
    join(work, 'register.mjs'),
    `import { appendFileSync } from 'node:fs'
import { register } from 'node:module'
register(${JSON.stringify(pathToFileURL(join(work, 'hooks.mjs')).href)})
process.on('exit', () => {
  if (process.env.STARTUP_LOG) appendFileSync(process.env.STARTUP_LOG, 'rss ' + process.resourceUsage().maxRSS + '\\n')
})
`,
  )
  // the first file to run --version builds dist/: over a minute on GitHub's runner (2026-12-19)
}, 180_000)

interface Start {
  ms: number
  /** dist chunks loaded */
  chunks: string[]
  /** peak resident memory in MB */
  rssMb: number
  stdout: string
  code: number | null
}

let runs = 0

/** Starts `node bin/gladoffice <args>`, writes `input` and closes stdin once `done(stdout)`. */
function start(
  args: string[],
  input = '',
  done: (stdout: string) => boolean = () => true,
  extraEnv: (home: string) => NodeJS.ProcessEnv = () => ({}),
): Promise<Start> {
  const log = join(work, `run-${++runs}.log`)
  const home = mkdtempSync(join(work, 'home-'))
  return new Promise((resolvePromise, reject) => {
    const t0 = performance.now()
    const child = spawn(process.execPath, ['--import', join(work, 'register.mjs'), bin, ...args], {
      env: { ...process.env, STARTUP_LOG: log, GLADOFFICE_HOME: home, ...extraEnv(home) },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => {
      stdout += d
      if (done(stdout)) child.stdin.end()
    })
    child.stderr.on('data', (d) => (stderr += d))
    child.stdin.write(input)
    if (done('')) child.stdin.end()
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`gladoffice ${args.join(' ')} did not finish: ${stderr}`))
    }, 30000)
    child.on('close', (code) => {
      clearTimeout(timer)
      const ms = performance.now() - t0
      const lines = existsSync(log) ? readFileSync(log, 'utf8').split('\n') : []
      const chunks = lines
        .filter((l) => l.startsWith('url '))
        .map((l) => l.slice(4))
        .filter((u) => u.startsWith(pathToFileURL(dist).href + '/') && u.endsWith('.mjs'))
        .map((u) => basename(new URL(u).pathname))
      const rss = lines.find((l) => l.startsWith('rss '))
      resolvePromise({
        ms,
        chunks,
        rssMb: rss ? Number(rss.slice(4)) / 1024 : NaN,
        stdout,
        code,
      })
    })
  })
}

function engineChunksOf(s: Start): string[] {
  for (const c of s.chunks) expect(engineChunk.has(c), `${c} is not in build-meta.json`).toBe(true)
  return s.chunks.filter((c) => engineChunk.get(c))
}

function describeEngines(chunks: string[]): string {
  return chunks.map((c) => `${c}: ${chunkInputs.get(c)!.slice(0, 5).join(', ')}`).join('\n')
}

const MCP_SESSION = [
  {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'startup-test', version: '1' },
    },
  },
  { jsonrpc: '2.0', method: 'notifications/initialized' },
  { jsonrpc: '2.0', id: 2, method: 'tools/list' },
]
  .map((m) => `${JSON.stringify(m)}\n`)
  .join('')

/** Generous ceilings: they catch the engines coming back into the entry, not machine noise. */
const ENTRY_RSS_MB = 120

describe('startup', () => {
  it('--version loads no engine chunk', async () => {
    const s = await start(['--version'])
    expect(s.code).toBe(0)
    expect(s.stdout).toMatch(/^gladoffice \d/)
    expect(s.chunks).toContain('gladoffice.mjs')
    const engines = engineChunksOf(s)
    expect(engines, describeEngines(engines)).toEqual([])
    expect(s.rssMb).toBeLessThan(ENTRY_RSS_MB)
  })

  it('the entry runs directly with node', () => {
    const r = spawnSync(process.execPath, [join(dist, 'gladoffice.mjs'), '--version'], {
      encoding: 'utf8',
    })
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(r.stdout).toMatch(/^gladoffice \d/)
  })

  it('bridge-host loads no engine chunk', async () => {
    // stdin closed at once: the browser went away, the relay stops
    const s = await start(['bridge-host', 'chrome-extension://startup-test/'])
    expect(s.code).toBe(0)
    const engines = engineChunksOf(s)
    expect(engines, describeEngines(engines)).toEqual([])
    expect(s.rssMb).toBeLessThan(ENTRY_RSS_MB)
  })

  it('an MCP initialize and tools/list round trip loads no engine chunk', async () => {
    const s = await start(['mcp'], MCP_SESSION, (out) => /"id":2[,}]/.test(out))
    const listed = s.stdout
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { id?: number; result?: { tools?: unknown[] } })
      .find((m) => m.id === 2)
    const tools = listed?.result?.tools as { name: string; inputSchema: unknown }[]
    expect(tools.length).toBeGreaterThan(20)
    // the typed op schemas come from dist/mcp-schemas.json
    const docsApply = tools.find((t) => t.name === 'docs_apply')
    expect(JSON.stringify(docsApply?.inputSchema)).toContain('"required":["op"]')
    const engines = engineChunksOf(s)
    expect(engines, describeEngines(engines)).toEqual([])
    expect(s.rssMb).toBeLessThan(ENTRY_RSS_MB)
  })

  it('the stdio MCP server removes its scratch folder when the client closes stdin', async () => {
    let temp = ''
    const s = await start(
      ['mcp'],
      MCP_SESSION,
      (out) => /"id":2[,}]/.test(out),
      (home) => {
        temp = home
        return { TMPDIR: home, TEMP: home, TMP: home }
      },
    )
    expect(s.code).toBe(0)
    expect(readdirSync(temp).filter((name) => name.startsWith('gladoffice-mcp-'))).toEqual([])
  })

  it('the stdio MCP server runs a tool call and answers with its result', async () => {
    const csv = join(work, 'stdio.csv')
    writeFileSync(csv, 'name,score\nAda,3\nGrace,5\n')
    const session = MCP_SESSION.replace(
      /\{"jsonrpc":"2\.0","id":2,"method":"tools\/list"\}\n/,
      `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'info', arguments: { file: csv } } })}\n`,
    )
    const s = await start(['mcp'], session, (out) => /"id":2[,}]/.test(out))
    const reply = s.stdout
      .split('\n')
      .filter(Boolean)
      .map(
        (l) =>
          JSON.parse(l) as {
            id?: number
            result?: { isError?: boolean; content?: { text?: string }[] }
          },
      )
      .find((m) => m.id === 2)
    expect(reply?.result?.isError).not.toBe(true)
    const envelope = JSON.parse(reply!.result!.content![0]!.text!)
    expect(envelope).toMatchObject({
      status: 'ok',
      tool: 'info',
      detail: { format: 'csv', rows: 3, columns: 2, delimiter: ',' },
    })
  })

  it('setup loads no engine chunk', async () => {
    // a temporary home with one agent and one browser, and nothing of the real home
    const s = await start(
      ['setup', '--json'],
      '',
      () => true,
      (home) => {
        mkdirSync(join(home, '.cursor'), { recursive: true })
        mkdirSync(join(home, '.mozilla'), { recursive: true })
        return {
          HOME: home,
          XDG_CONFIG_HOME: join(home, '.config'),
          GLADOFFICE_CONFIG_DIR: join(home, 'gladoffice-config'),
          GLADOFFICE_AUDIT_LOG: 'off',
          CLAUDE_CONFIG_DIR: '',
          CODEX_HOME: '',
          LOCALAPPDATA: join(home, 'AppData', 'Local'),
          APPDATA: join(home, 'AppData', 'Roaming'),
        }
      },
    )
    expect(s.code, s.stdout).toBe(0)
    expect(JSON.parse(s.stdout).tool).toBe('setup')
    const engines = engineChunksOf(s)
    expect(engines, describeEngines(engines)).toEqual([])
    expect(s.rssMb).toBeLessThan(ENTRY_RSS_MB)
  })

  it('the build imports every command module by its fixed name', () => {
    // the command definitions may sit in a shared chunk: look at every file the build wrote
    const code = [...engineChunk.keys()].map((f) => readFileSync(join(dist, f), 'utf8')).join('\n')
    const lazy = new Set([...code.matchAll(/import\("\.\/(lazy-[^"]+)"\)/g)].map((m) => m[1]!))
    const entries = [...engineChunk.keys()].filter((f) => f.startsWith('lazy-'))
    expect(entries).toContain('lazy-commands-audio-run.mjs')
    expect(entries).toContain('lazy-mcp-server.mjs')
    for (const name of entries) expect(lazy.has(name), name).toBe(true)
  })

  it('an engine command loads its engine chunk on first use', async () => {
    const s = await start(['info', join(work, 'missing.docx'), '--json'])
    expect(s.code).toBe(2)
    const engines = engineChunksOf(s)
    expect(engines.some((c) => chunkInputs.get(c)!.some((i) => i.includes('docx-engine/')))).toBe(
      true,
    )
  })

  it('a Draco-compressed GLB reads through the bundled CLI', async () => {
    // the bundled chunks are not where three's relative decoder URLs point: dist/draco/
    // holds the copies build.mjs ships (docs/spec/scene3d.md, CLI packaging)
    expect(existsSync(join(dist, 'draco', 'draco_decoder.wasm'))).toBe(true)
    // the model3d command is there only in a build with the 3D switch on (docs/spec/scene3d.md,
    // Feature switch); an off build keeps only model3d search
    const { features } = JSON.parse((await start(['--version', '--json'])).stdout)
    if (!features.model3d) {
      const off = await start(['model3d', 'read', 'x.glb', '--json'])
      expect(JSON.parse(off.stdout)).toMatchObject({
        code: 'invalid_argument',
        detail: { supported: ['search'] },
      })
      return
    }
    const fixture = resolve(here, '../scene3d-core/tests/fixtures/box-draco.glb')
    const s = await start(['model3d', 'read', fixture, '--json'])
    expect(s.code, s.stdout).toBe(0)
    expect(JSON.parse(s.stdout).detail).toMatchObject({ nodes: 1, triangles: 12 })
  })

  it('the entry starts in a fraction of the time the engines take to load', async () => {
    const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)]!
    const entry: number[] = []
    for (let i = 0; i < 3; i++) entry.push((await start(['--version'])).ms)
    // every engine chunk imported in one process, but the dictionaries the CLI never loads, whose
    // stubs throw (build.mjs, EDITOR_DICTIONARY)
    const urls = [...engineChunk]
      .filter(([c, e]) => e && !readFileSync(join(dist, c), 'utf8').includes('CLI speaks English'))
      .map(([c]) => pathToFileURL(join(dist, c)).href)
    const engines: number[] = []
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      const r = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', `for (const u of ${JSON.stringify(urls)}) await import(u)`],
        { encoding: 'utf8' },
      )
      expect(r.status, r.stderr).toBe(0)
      engines.push(performance.now() - t0)
    }
    expect(median(entry)).toBeLessThan(median(engines) / 2)
  })
})
