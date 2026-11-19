// SPDX-License-Identifier: Apache-2.0
// The MCP apply tools advertise `ops` without the op names; the guide lists them and the CLI
// validates every op (docs/spec/agent-editors.md, Guides and the token budget).
import { copyFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import type { GuideDomain } from '../src/op-catalog'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir, writeMinimalPdf } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

let ctx: McpContext
let client: Client
let dir: string

type Result = { isError?: boolean; text: string; json: () => any }

async function call(name: string, args: Record<string, unknown>): Promise<Result> {
  const r = (await client.callTool({ name, arguments: args })) as {
    isError?: boolean
    content: { type: string; text: string }[]
  }
  const text = r.content.map((c) => c.text).join('\n')
  const envelope = r.content.at(-1)?.text ?? ''
  return { isError: r.isError === true, text, json: () => JSON.parse(envelope) }
}

/** Every `op` property of a tool schema that enumerates more than one name, by path. */
function enumOfOpNames(schema: unknown, path = '$'): string[] {
  if (Array.isArray(schema)) return schema.flatMap((v, i) => enumOfOpNames(v, `${path}[${i}]`))
  if (!schema || typeof schema !== 'object') return []
  const node = schema as Record<string, unknown>
  const op = (node.properties as Record<string, { enum?: unknown[] }> | undefined)?.op
  const out = op?.enum && op.enum.length > 1 ? [`${path}.properties.op`] : []
  for (const [key, value] of Object.entries(node))
    out.push(...enumOfOpNames(value, `${path}.${key}`))
  return out
}

beforeAll(async () => {
  dir = tempDir()
  ctx = createContext({
    cwd: dir,
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    log: () => {},
  })
  const server = await createMcpServer(ctx, {
    registry: defaultRegistry(true),
    with3d: true,
    libraries: { templates: true, music: true, pictures: true },
  })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'test', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client?.close()
  await disposeContext(ctx)
})

describe('mcp op names', () => {
  it('no tool schema enumerates op names', async () => {
    const { tools } = await client.listTools()
    const found = tools.flatMap((t) => enumOfOpNames(t.inputSchema, t.name))
    expect(found).toEqual([])
    // the four text ops keep their typed one-op variants
    const text = tools.find((t) => t.name === 'text_apply')!
    expect(JSON.stringify(text.inputSchema)).toContain('"enum":["replaceLines"]')
  })

  it('an unknown op name gets the structured error with a did-you-mean in every apply tool', async () => {
    const files: Record<string, () => Promise<string>> = {
      docs: async () => {
        const docx = join(dir, 'names.docx')
        copyFileSync(DOCX, docx)
        return docx
      },
      sheets: async () => {
        const out = join(dir, 'names.xlsx')
        expect((await call('create_xlsx', { data: [['a', 1]], out })).isError).toBe(false)
        return out
      },
      slides: async () => {
        const out = join(dir, 'names.pptx')
        expect((await call('create_pptx', { ops: [], out })).isError).toBe(false)
        return out
      },
      design: async () => {
        const out = join(dir, 'names.glad')
        const r = await call('design_create', { out, blank: '1080x1080' })
        expect(r.isError, r.text).toBe(false)
        return out
      },
      music: async () => {
        const out = join(dir, 'names.gladmusic')
        expect((await call('create_music', { out })).isError).toBe(false)
        return out
      },
      svg: async () => {
        const out = join(dir, 'names.svg')
        const r = await call('svg_create', { out, width: 100, height: 100 })
        expect(r.isError, r.text).toBe(false)
        return out
      },
      audio: async () => {
        const out = join(dir, 'names.wav')
        const tone = new Float32Array(8000).map((_, i) => 0.2 * Math.sin(i / 3))
        writeFileSync(out, writeWav([tone], 8000))
        return out
      },
      image: async () => {
        const out = join(dir, 'names.png')
        const png = new PNG({ width: 4, height: 4 })
        png.data.fill(255)
        writeFileSync(out, PNG.sync.write(png))
        return out
      },
      pdf: async () => {
        const out = join(dir, 'names.pdf')
        writeMinimalPdf(out, ['p1', 'p2'])
        return out
      },
    }
    // model3d_apply runs only with the build's 3D switch on (mcp-workflows-model3d.test.ts)
    const tools: [string, GuideDomain][] = [
      ['docs_apply', 'docs'],
      ['sheet_apply', 'sheets'],
      ['slides_apply', 'slides'],
      ['design_apply', 'design'],
      ['music_apply', 'music'],
      ['svg_apply', 'svg'],
      ['audio_apply', 'audio'],
      ['image_apply', 'image'],
      ['pdf_apply', 'pdf'],
    ]
    const listed = (await client.listTools()).tools
    const typos: Partial<Record<GuideDomain, string>> = {}
    for (const [tool, domain] of tools) {
      const description = listed.find((t) => t.name === tool)!.description
      expect(description, tool).toContain(`guide("${domain}")`)
      const names = (await loadCatalog(domain)).ops
        .filter((o) => o.available !== false)
        .map((o) => o.op)
      const name = names.find((n) => !names.some((m) => m !== n && m.startsWith(n)))!
      typos[domain] = name
      const r = await call(tool, { file: await files[domain]!(), ops: [{ op: `${name}x` }] })
      expect(r.isError, `${tool}: ${r.text}`).toBe(true)
      expect(r.text, tool).not.toContain('Input validation error')
      expect(r.json().detail.failures[0], tool).toMatchObject({
        index: 0,
        op: `${name}x`,
        reason: 'unknown_op',
        did_you_mean: name,
      })
    }
    // create_pptx takes the slides ops the same way
    const created = await call('create_pptx', {
      ops: [{ op: `${typos.slides}x` }],
      out: join(dir, 'names-2.pptx'),
    })
    expect(created.isError).toBe(true)
    expect(created.json().detail.failures[0]).toMatchObject({
      reason: 'unknown_op',
      did_you_mean: typos.slides,
    })
  }, 120_000)
})
