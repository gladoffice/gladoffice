// SPDX-License-Identifier: Apache-2.0
// Guides and hints per surface (docs/spec/agent-editors.md, Guides per surface).
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, runJson, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { resolveTools } from '../src/mcp/tools'
import { commandToCall, mcpEnvelope, mcpWording } from '../src/mcp/wording'
import { IN_APP_TOOLS, outsideApp, surfaceVariant } from '../src/surface'
import { tempDir } from './helpers'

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
  ['slides', 'design'],
  ['slides', 'spec'],
  ['slides', 'insert'],
  ['slides', 'element'],
  ['slides', 'slide'],
  ['slides', 'text'],
  ['slides', 'deck'],
  ['design', 'check'],
]

const inApp = (text: string) =>
  IN_APP_TOOLS.filter((name) => new RegExp(`\\b${name}\\b`).test(text))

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
    expect(design).toContain('`gladoffice slides check deck/outline.json --json`')
    expect(design).not.toContain('deck_page')
  })

  it('mcp results name the tool to call next', async () => {
    const found = await call('music_library_search', { query: 'canon', limit: 1 })
    expect(JSON.parse(found.text).detail.next).toMatch(
      /^copy one into a file with `music_library_open/,
    )
    const missing = await call('music_library_open', { id: 'no-such-piece', out: 'x.gladmusic' })
    expect(missing.isError).toBe(true)
    expect(missing.text).not.toContain('gladoffice music')
    expect(missing.text).toContain('music_library_search')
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
    ).toBe('`create_pptx {"spec":[…],"outline":"deck/outline.json"}`')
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
      '<!-- SPDX-License-Identifier: MIT -->\nA <!-- cli -->cli<!-- /cli --><!-- mcp -->mcp<!-- /mcp --> B'
    expect(surfaceVariant(text, 'cli')).toBe('A cli B')
    expect(surfaceVariant(text, 'mcp')).toBe('A mcp B')
    expect(outsideApp('ids from `read_slide`', 'mcp')).toBe('ids from slides_read')
    expect(outsideApp('ids from `read_slide`', 'cli')).toBe('ids from `gladoffice slides read`')
  })
})
