// SPDX-License-Identifier: Apache-2.0
// Guides and hints per surface (docs/spec/agent-editors.md, Guides per surface).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import type { GuideDomain } from '../src/op-catalog'
import { createContext, disposeContext, runJson, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { resolveTools } from '../src/mcp/tools'
import { commandToCall, mcpEnvelope, mcpMessageTerms, mcpWording } from '../src/mcp/wording'
import { IN_APP_TOOLS, outsideApp, surfaceVariant } from '../src/surface'
import { appToolNames } from './app-tool-names'
import { tempDir } from './helpers'
import { FAKE_TOOLS } from './live-helpers'

// every guide and hint, the 3D ones too, with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: true,
}))

const registry = defaultRegistry()
const tools = resolveTools(registry)

/** Every guide an agent reads: each domain, each group, and the long slides and design guides. */
const GUIDES: [string, string?][] = [
  ['docs'],
  ['sheets'],
  ['slides'],
  ['design'],
  ['text'],
  ['music'],
  ['svg'],
  ['svg', 'bones'],
  ['slides', 'design'],
  ['slides', 'spec'],
  ['design', 'design'],
  ['slides', 'insert'],
  ['slides', 'element'],
  ['slides', 'slide'],
  ['slides', 'text'],
  ['slides', 'deck'],
  ['design', 'check'],
]

const inApp = (text: string) =>
  IN_APP_TOOLS.filter((name) => new RegExp(`\\b${name}\\b`).test(text))

const DOMAINS: GuideDomain[] = [
  'docs',
  'sheets',
  'slides',
  'design',
  'text',
  'music',
  '3d',
  'svg',
  'audio',
  'subtitles',
  'image',
  'pdf',
]

/** A gladoffice command named in prose (a URI such as gladoffice://guide/… is not one). */
const COMMAND =
  /\bgladoffice(?: --?[a-z]+)* (?:docs|sheet|slides|design|text|music|model3d|svg|audio|guide|create|convert|render|merge|info|pdf|live|mcp|skill|setup|help|bridge-host)\b/
/** A tool-shaped word outside a field path such as detail.text_in_picture. */
const TOOLISH =
  /(?<!\.)\b(?:docs|sheets?|slides|design|text|music|model3d|svg|audio|deck|create|pdf|live|template|style|apply|write|read|get|generate|regenerate|execute|insert|replace|web)_[a-z_]+\b/g

interface Vocabulary {
  tools: Set<string>
  ops: Set<string>
  /** the app assistants' tools that no MCP tool or op shares */
  inAppOnly: string[]
}

async function vocabulary(mcpTools: string[]): Promise<Vocabulary> {
  // every live tool the app gives an outside AI (the API snapshot), not only the fake app's
  const snapshot = readFileSync(new URL('../api/live-tools.json', import.meta.url), 'utf8')
  const live = Object.keys((JSON.parse(snapshot) as { live_tools: object }).live_tools)
  const tools = new Set([...mcpTools, ...FAKE_TOOLS.map((t) => `live_${t.name}`), ...live])
  const ops = new Set<string>()
  for (const domain of DOMAINS) for (const e of (await loadCatalog(domain)).ops) ops.add(e.op)
  const inAppOnly = appToolNames().filter((n) => !tools.has(n) && !ops.has(n))
  return { tools, ops, inAppOnly }
}

/** What an MCP client must never read: a command, an app assistant's tool, a tool or op that does not exist. */
function wordingProblems(text: string, v: Vocabulary): string[] {
  const out: string[] = []
  const command = COMMAND.exec(text)
  if (command) out.push(`names a command: ${command[0]}`)
  for (const name of v.inAppOnly)
    if (new RegExp(`(?<![\\w.-])${name}(?![\\w-])`).test(text)) out.push(`names the app's ${name}`)
  for (const [word] of text.matchAll(TOOLISH))
    if (!v.tools.has(word) && !v.ops.has(word)) out.push(`names no tool or op: ${word}`)
  // (one letter is a path command of a custom geometry, not an op)
  for (const [, op] of text.matchAll(/"op"\s*:\s*"([A-Za-z_]{2,})"/g))
    if (!v.ops.has(op!)) out.push(`names no op: ${op}`)
  for (const [, tool] of text.matchAll(/`([a-z][a-z0-9_]*) \{/g))
    if (!v.tools.has(tool!)) out.push(`calls no tool: ${tool}`)
  return [...new Set(out)]
}

/** Every description string of a JSON schema, with its path. */
function descriptions(schema: unknown, path = ''): [string, string][] {
  if (Array.isArray(schema)) return schema.flatMap((s, i) => descriptions(s, `${path}[${i}]`))
  if (!schema || typeof schema !== 'object') return []
  return Object.entries(schema).flatMap(([k, v]) =>
    k === 'description' && typeof v === 'string'
      ? [[`${path}.description`, v] as [string, string]]
      : descriptions(v, `${path}.${k}`),
  )
}

describe('guides and hints per surface', () => {
  let ctx: McpContext
  let client: Client

  beforeAll(async () => {
    ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry })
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
    return { isError: r.isError === true, text: content.find((c) => c.type === 'text')?.text ?? '' }
  }

  it('mcp guides name MCP tools, never gladoffice commands or the app assistant tools', async () => {
    for (const [domain, topic] of GUIDES) {
      const r = await call('guide', { domain, ...(topic ? { topic } : {}) })
      const where = `guide ${domain} ${topic ?? ''}`
      expect(r.isError, `${where}: ${r.text.slice(0, 200)}`).toBe(false)
      expect(r.text, where).not.toMatch(/`gladoffice /)
      expect(inApp(r.text), where).toEqual([])
      expect(r.text, where).not.toContain('setTextStyle')
      expect(r.text, where).not.toContain('SPDX-License-Identifier')
    }
    // the deck guides deck_start returns are the MCP ones
    const design = await call('guide', { domain: 'slides', topic: 'design' })
    expect(design.text).toContain('deck_page')
    expect(design.text).not.toContain('capabilities')
    const resource = await client.readResource({ uri: 'gladoffice://guide/slides/design' })
    expect((resource.contents[0] as { text: string }).text).toContain('deck_build')
  })

  it('every tool, schema and resource text names MCP tools and real ops', async () => {
    const listed = (await client.listTools()).tools
    const v = await vocabulary(listed.map((t) => t.name))
    const found: string[] = []
    const scan = (where: string, text: string) =>
      found.push(...wordingProblems(text, v).map((p) => `${where}: ${p}`))
    scan('instructions', client.getInstructions() ?? '')
    for (const tool of listed) {
      scan(`${tool.name} description`, tool.description ?? '')
      for (const [path, text] of descriptions(tool.inputSchema))
        scan(`${tool.name} input${path}`, text)
    }
    const { resources } = await client.listResources()
    expect(resources.length).toBeGreaterThan(0)
    for (const r of resources) {
      scan(`${r.uri} description`, r.description ?? '')
      const read = await client.readResource({ uri: r.uri })
      scan(r.uri, (read.contents[0] as { text: string }).text)
    }
    expect(found).toEqual([])
  })

  it('every guide of every domain, group and op over MCP names MCP tools and real ops', async () => {
    const v = await vocabulary((await client.listTools()).tools.map((t) => t.name))
    const found: string[] = []
    const topics: [GuideDomain, string?, boolean?][] = [
      ['slides', 'design'],
      ['slides', 'spec'],
      ['design', 'check'],
      ['design', 'design'],
    ]
    for (const domain of DOMAINS) {
      const catalog = await loadCatalog(domain)
      topics.push([domain], [domain, undefined, true])
      for (const g of catalog.groups) topics.push([domain, g.name])
      for (const e of catalog.ops) topics.push([domain, e.op])
    }
    for (const [domain, topic, index] of topics) {
      const r = await call('guide', {
        domain,
        ...(topic ? { topic } : {}),
        ...(index ? { index: true } : {}),
      })
      const where = `guide ${domain} ${topic ?? ''}${index ? ' --index' : ''}`
      expect(r.isError, `${where}: ${r.text.slice(0, 200)}`).toBe(false)
      found.push(...wordingProblems(r.text, v).map((p) => `${where}: ${p}`))
    }
    expect(found).toEqual([])
  })

  it('hints in results and errors over MCP name MCP tools and real ops', async () => {
    const listed = (await client.listTools()).tools
    const v = await vocabulary(listed.map((t) => t.name))
    const dir = tempDir()
    const found: string[] = []
    const scan = async (tool: string, args: Record<string, unknown>, echoed?: string) => {
      const r = await call(tool, args)
      found.push(
        ...wordingProblems(r.text, v)
          // an error quotes the bad op it was sent
          .filter((p) => !echoed || !p.endsWith(`: ${echoed}`))
          .map((p) => `${tool} ${JSON.stringify(args)}: ${p}`),
      )
      return r
    }
    // every tool with a file that is not there, or with nothing at all
    for (const tool of listed) {
      if (tool.name.startsWith('live_')) continue
      const props = Object.keys((tool.inputSchema as { properties?: object }).properties ?? {})
      const args: Record<string, unknown> = {}
      for (const key of props)
        if (['file', 'from', 'dir'].includes(key)) args[key] = join(dir, `missing-${key}.bin`)
      if (props.includes('out')) args.out = join(dir, `${tool.name}-out.bin`)
      await scan(tool.name, args)
      await scan(tool.name, {})
    }
    // a bad op in every op batch, an unknown guide domain, and a deck page without an outline
    const text = join(dir, 'a.txt')
    writeFileSync(text, 'a\n')
    await scan('text_apply', { file: text, ops: [{ op: 'replaceTxt' }] }, 'replaceTxt')
    await scan('guide', { domain: 'slidez' })
    await scan('guide', { domain: 'slides', topic: 'setTxt' })
    const pages = join(dir, 'pages')
    await scan('deck_start', { dir: pages, style: '# Style', outline: { pages: [] } })
    const created = await scan('create_pptx', {
      spec: { pages: [{ title: 'One', elements: [] }] },
      out: join(dir, 'spec.pptx'),
    })
    expect(created.text.length).toBeGreaterThan(0)
    expect(found).toEqual([])
  })

  it('every gladoffice command a hint in the sources names becomes a tool call over MCP', () => {
    const src = join(__dirname, '../src')
    // the command line's own commands: help, installers, setup and the live relay never answer an MCP call
    // `help` answers a verb no MCP tool sends; the sheet transaction label is not shown to anyone
    // signing in is named in the help of `publish` and `content`, which are no MCP tools
    const unreachable = [
      /`gladoffice help [a-z0-9]+`/,
      /summary: 'gladoffice sheet apply'/,
      /the sign-in of `gladoffice login( github)?`/,
    ]
    const cliOnly =
      /^(cli|launch|native-host|setup|agent-[a-z-]+|commands\/(mcp|skill|live|bridge-host|help|setup)|live\/.*|mcp\/.*)\.ts$/
    const files = (d: string): string[] =>
      readdirSync(d).flatMap((f) =>
        statSync(join(d, f)).isDirectory() ? files(join(d, f)) : [join(d, f)],
      )
    const found: string[] = []
    for (const file of files(src)) {
      const name = relative(src, file).split('\\').join('/')
      if (!name.endsWith('.ts') || cliOnly.test(name)) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line) || unreachable.some((r) => r.test(line))) return
        const where = `${name}:${i + 1}`
        for (const [, command] of line.matchAll(/\\?`gladoffice ([^`$\\]+)\\?`/g))
          if (!commandToCall(command!, tools))
            found.push(`${where}: no tool runs \`gladoffice ${command}\``)
        // a whole string that is one command (a usage line) is rewritten too
        for (const [, command] of line.matchAll(/'gladoffice ([^'`$]+)'/g))
          if (!commandToCall(command!, tools)) found.push(`${where}: no tool runs '${command}'`)
        // any other command outside backticks is not rewritten
        const bare = line
          .replace(/\\?`gladoffice [^`]*\\?`/g, '')
          .replace(/'gladoffice [^'`$]+'/g, '')
        const hit = COMMAND.exec(bare)
        if (hit) found.push(`${where}: ${hit[0]} outside backticks`)
      })
    }
    expect(found).toEqual([])
  })

  it('the command line keeps its own wording, without the app assistant tools', async () => {
    for (const [domain, topic] of GUIDES) {
      const r = await runJson(['guide', domain, ...(topic ? [topic] : [])], ctx)
      const text = r.ok!.summary
      const where = `guide ${domain} ${topic ?? ''}`
      expect(inApp(text), where).toEqual([])
      expect(text, where).not.toContain('setTextStyle')
      expect(text, where).not.toContain('SPDX-License-Identifier')
    }
    const design = (await runJson(['guide', 'slides', 'design'], ctx)).ok!.summary
    expect(design).toContain('`gladoffice slides check deck/outline.json --fail-on error --json`')
    expect(design).not.toContain('deck_page')
  })

  it('mcp results name the tool to call next', async () => {
    const found = await call('music_library_search', { query: 'canon', limit: 1 })
    expect(JSON.parse(found.text).detail.hint).toMatch(
      /^copy one into a file with `music_library_open/,
    )
    const missing = await call('music_library_open', { id: 'no-such-piece', out: 'x.gladmusic' })
    expect(missing.isError).toBe(true)
    expect(missing.text).not.toContain('gladoffice music')
    expect(missing.text).toContain('music_library_search')
  })

  it('a file named as an app tool keeps its name in a result', () => {
    const result = {
      summary: 'created read_notes.docx',
      output_path: '/work/template_search/read_notes.docx',
      detail: { hint: 'call read_notes. Then write_content' },
    }
    expect(mcpEnvelope(result, tools)).toEqual({
      ...result,
      detail: { hint: 'call docs_read with notes. Then design_write' },
    })
  })

  it('mcp error wording leaves backtick spans alone', () => {
    const write = tools.find((t) => t.name === 'design_write')!
    const worded = mcpEnvelope(
      {
        message: 'pass --template, or lay out content with `design write --template <id>`',
        suggestion: 'run `x --force` or pass --force',
      },
      tools,
      mcpMessageTerms(write.params, '/scratch'),
    )
    expect(worded.message).toBe(
      'pass `template`, or lay out content with `design write --template <id>`',
    )
    expect(worded.suggestion).toBe('run `x --force` or pass `force`')
  })

  it('turns a gladoffice command into its tool call', () => {
    expect(commandToCall('gladoffice slides check deck/outline.json --json', tools)).toEqual({
      tool: 'slides_check',
      args: { file: 'deck/outline.json' },
      unknown: [],
    })
    // inline parameters (ops, specs) are written as such, not as file paths
    expect(
      mcpWording(
        '`gladoffice create --type pptx --spec deck/pages --outline deck/outline.json`',
        tools,
      ),
    ).toBe('`create_pptx {"spec_dir":"deck/pages","outline_file":"deck/outline.json"}`')
    expect(
      mcpWording('`gladoffice create --type pptx --spec deck.json --out deck.pptx`', tools),
    ).toBe('`create_pptx {"spec":{"pages":[…]},"out":"deck.pptx"}`')
    expect(commandToCall('gladoffice guide slides spec', tools)).toMatchObject({
      tool: 'guide',
      args: { domain: 'slides', topic: 'spec' },
    })
    expect(commandToCall('gladoffice render deck.pdf --out shots --page 2', tools)).toMatchObject({
      tool: 'render',
      args: { file: 'deck.pdf', out: 'shots', page: 2 },
    })
    expect(commandToCall('gladoffice capabilities --json', tools)).toBeNull()
    expect(mcpWording('run `gladoffice design read <file>` first', tools)).toBe(
      'run `design_read {"file":"<file>"}` first',
    )
    // document content is never rewritten
    const envelope = {
      summary: 'see `gladoffice docs read a.docx`',
      detail: { text: 'type `gladoffice docs read a.docx`', next: 'use get_document_context' },
    }
    expect(mcpEnvelope(envelope, tools)).toEqual({
      summary: 'see `docs_read {"file":"a.docx"}`',
      detail: { text: 'type `gladoffice docs read a.docx`', next: 'use docs_read' },
    })
  })

  it('keeps one surface of a guide and rewrites the app tools for each', () => {
    const text =
      '<!-- SPDX-License-Identifier: Apache-2.0 -->\nA <!-- cli -->cli<!-- /cli --><!-- mcp -->mcp<!-- /mcp --> B'
    expect(surfaceVariant(text, 'cli')).toBe('A cli B')
    expect(surfaceVariant(text, 'mcp')).toBe('A mcp B')
    expect(outsideApp('ids from `read_slide`', 'mcp')).toBe('ids from slides_read')
    expect(outsideApp('ids from `read_slide`', 'cli')).toBe('ids from `gladoffice slides read`')
  })
})
