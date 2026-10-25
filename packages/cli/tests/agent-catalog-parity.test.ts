// SPDX-License-Identifier: Apache-2.0
// The in-app agent catalogs (Code & Text, the artboard editor) against the MCP server:
// docs/spec/agent-editors.md, Shared catalogs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { promptPath } from '@gladoffice/stylepick/prompt'
import { promptData } from '../../stylepick/tools/prompts/data'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { textTools } from '../../../apps/code/src/agent/tools'
import { artboardTools } from '../../artboard/src/agent/tools'
import { musicTools } from '../../../apps/music/src/agent/surface'
import { defaultRegistry } from '../src/cli'
import { designOpCatalog } from '../src/formats/design'
import { textOpCatalog } from '../src/formats/text'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'

type Schema = Record<string, unknown> & {
  properties?: Record<string, Schema>
  items?: Schema
  required?: string[]
}

/** What each side has that the other cannot: MCP tools write files, in-app tools need the live editor. */
const MCP_ONLY = {
  design: ['design_create'],
  text: [] as string[],
  // the library tools are the workspace control's in the app (apps/web/src/control.ts)
  music: ['create_music', 'music_render', 'music_library_search', 'music_library_open'],
}
const IN_APP_ONLY = {
  design: [
    'write_design',
    'restyle_design',
    'add_slide',
    'set_slide_notes',
    // measured with the browser's fonts; the picture library is the app's
    'measure_text',
    'picture_search',
    'picture_replace',
  ],
  text: [] as string[],
  music: [] as string[],
}
/** shared tools without the domain's prefix: the template tools (docs/spec/ai.md) */
const UNPREFIXED = {
  design: ['template_search', 'apply_template', 'write_content', 'style_prompt'],
  text: [] as string[],
  music: [] as string[],
}
/** shared tools that read the catalogue, not a file */
const NO_FILE = ['template_search', 'style_prompt']
/** same name, own input: the in-app guide reads the open editor's topics, the MCP guide takes a domain */
const OWN_INPUT = ['guide']

describe('agent catalog parity', () => {
  let ctx: McpContext
  let client: Client
  let mcp: Map<string, Schema>

  beforeAll(async () => {
    const data = tempDir()
    const path = join(data, promptPath('woodcut', 'en'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify({ woodcut: promptData('woodcut', 'en') }))
    ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_STYLEPICK_DATA: data },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'parity', version: '0' })
    await client.connect(b)
    const { tools } = await client.listTools()
    mcp = new Map(tools.map((t) => [t.name, t.inputSchema as Schema]))
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  it('the MCP server lists the same tools as the in-app catalog', () => {
    const domains = {
      text: { prefix: 'text_', tools: textTools() },
      design: {
        prefix: 'design_',
        tools: Object.values(artboardTools()).flat(),
      },
      music: { prefix: 'music_', tools: musicTools() },
    }
    for (const [domain, { prefix, tools }] of Object.entries(domains)) {
      const key = domain as keyof typeof IN_APP_ONLY
      const inApp = tools.map((t) => t.tool.name)
      const shared = inApp.filter(
        (name) => !IN_APP_ONLY[key].includes(name) && !OWN_INPUT.includes(name),
      )
      const mcpNames = [...mcp.keys()].filter(
        (name) => name.startsWith(prefix) || UNPREFIXED[key].includes(name),
      )
      // every shared in-app tool is an MCP tool, and every MCP tool of the domain is
      // in the app unless it only makes sense on files
      expect(shared.sort()).toEqual(mcpNames.filter((n) => !MCP_ONLY[key].includes(n)).sort())
      for (const name of IN_APP_ONLY[key]) expect(mcp.has(name)).toBe(false)
      for (const name of MCP_ONLY[key]) expect(mcp.has(name)).toBe(true)
      for (const tool of tools) {
        const own = tool.tool.inputSchema as Schema
        const remote = mcp.get(tool.tool.name)
        if (!remote || OWN_INPUT.includes(tool.tool.name)) continue
        // the MCP tools take the file path where the in-app tools act on the open document
        if (!NO_FILE.includes(tool.tool.name)) expect(remote.properties?.file).toBeDefined()
        expect(own.properties?.file).toBeUndefined()
        if (own.properties?.ops) {
          expect(own.properties.ops.items).toEqual(remote.properties?.ops?.items)
          expect(own.required).toContain('ops')
          expect(remote.required).toContain('ops')
        }
      }
    }
  })

  it('MCP style_prompt returns Markdown from the shared local data', async () => {
    const result = await client.callTool({
      name: 'style_prompt',
      arguments: { style: 'woodcut', kind: 'poster' },
    })
    expect(result.isError).not.toBe(true)
    const content = result.content as { type: string; text?: string }[]
    const text = content.find((c) => c.type === 'text')?.text
    expect(text).toContain('# Linocut and woodcut')
    expect(text).toContain('## Palette')
    expect(text).not.toContain('{subject}')
    const missing = await client.callTool({ name: 'style_prompt', arguments: { style: 'missing' } })
    expect(missing.isError).toBe(true)
    expect(JSON.stringify(missing.content)).toContain('GLADOFFICE_STYLEPICK_DATA')
  })

  it('template_search answers a recommended hit by decision over MCP as in the app', async () => {
    // docs/spec/ai.md, Outside agents: CLI and MCP, Decisions; a mocked Jev
    const decided = createContext({
      cwd: tempDir(),
      env: {
        ...process.env,
        GLADOFFICE_AUDIT_LOG: 'off',
        GLADOFFICE_DECISIONS: 'jev',
        TYPESAFE_API_KEY: 'sk-test',
      },
      log: () => {},
    })
    const server = await createMcpServer(decided, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const jevClient = new Client({ name: 'parity-decisions', version: '0' })
    await jevClient.connect(b)
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      const { questions } = JSON.parse(String(init.body)) as {
        questions: { template: { criteria: Record<string, unknown> } }
      }
      const options = Object.keys(questions.template.criteria)
      const answer = {
        type: 'choice',
        choice: options[1],
        probabilities: Object.fromEntries(options.map((o, i) => [o, i === 1 ? 1 : 0])),
      }
      return new Response(JSON.stringify({ answers: { template: answer } }), { status: 200 })
    })
    try {
      const r = await jevClient.callTool({
        name: 'template_search',
        arguments: { query: 'annual report', kind: 'deck' },
      })
      const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === 'text')
      const { detail } = JSON.parse(text?.text ?? '{}')
      expect(detail.recommended).toBe(detail.hits[1].id)
      expect(detail.decisions).toBe('jev')
      // both catalogs tell the agent about the recommended hit
      const inApp = artboardTools().templates.find((t) => t.tool.name === 'template_search')!
      expect(inApp.tool.description).toMatch(/recommended/)
      const { tools } = await jevClient.listTools()
      expect(tools.find((t) => t.name === 'template_search')?.description).toMatch(/recommended/)
    } finally {
      vi.unstubAllGlobals()
      await jevClient.close()
      disposeContext(decided)
    }
  })

  it('the in-app ops schemas list every op of the shared catalogs', () => {
    const ops = (tools: ReturnType<typeof textTools>, name: string) =>
      (tools.find((t) => t.tool.name === name)!.tool.inputSchema as Schema).properties!.ops!.items!
    // the four text ops stay typed; the design ops are advertised by name (guide <topic>)
    const text = ops(textTools(), 'text_apply').anyOf as Schema[]
    expect(text.map((v) => (v.properties!.op!.enum as string[])[0])).toEqual(
      textOpCatalog().ops.map((o) => o.op),
    )
    expect(ops(artboardTools().common, 'design_apply').properties!.op!.enum).toEqual(
      designOpCatalog().ops.map((o) => o.op),
    )
  })
})
