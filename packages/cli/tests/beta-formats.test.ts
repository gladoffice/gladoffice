// SPDX-License-Identifier: Apache-2.0
// The Beta formats switch (docs/spec/architecture.md, Feature switches): off in the Alpha
// build, DjVu, XPS and DXF have no read tool and Pages, Numbers, Keynote, Visio, Publisher,
// DjVu, XPS and DXF no category or route; on, they all come back. Nothing is deleted.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { FEATURE_BETA_FORMATS } from '@gladoffice/platform/features'
import { defaultRegistry } from '../src/cli'
import { allRoutes } from '../src/commands/convert'
import { exportGuide } from '../src/commands/export-run'
import { viewersGuide } from '../src/commands/viewers'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { resolveTools } from '../src/mcp/tools'
import { run, tempDir } from './helpers'

const BETA_TOOLS = ['paged_read', 'cad_read']

async function toolNames(withBetaFormats: boolean): Promise<string[]> {
  const ctx = createContext({
    cwd: tempDir(),
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    log: () => {},
  })
  const server = await createMcpServer(ctx, { withBetaFormats })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'beta', version: '0' })
  await client.connect(b)
  const names = (await client.listTools()).tools.map((t) => t.name)
  await client.close()
  disposeContext(ctx)
  return names
}

/** the extensions the export guide lists under a category */
const categorised = (guide: string) =>
  guide
    .split('## Categories for several files')[1]!
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .flatMap((line) => line.slice(2).split(': ')[1]!.split(', '))

describe('Beta formats switch', () => {
  it('is off by default, as in the Alpha build', () => {
    expect(FEATURE_BETA_FORMATS).toBe(false)
  })

  it('off: no DjVu, XPS or DXF tool, command, guide line, category or route', async () => {
    const names = await toolNames(false)
    for (const tool of BETA_TOOLS) expect(names).not.toContain(tool)
    expect(names).toContain('ebook_read')
    const registry = defaultRegistry()
    expect(registry.get('paged')).toBeUndefined()
    expect(registry.get('cad')).toBeUndefined()
    expect(resolveTools(registry).map((t) => t.name)).not.toContain('paged_read')
    expect(viewersGuide(false)).not.toMatch(/paged|cad_read|DjVu|XPS|DXF/)
    const guide = exportGuide(false)
    const exts = categorised(guide)
    for (const ext of ['pages', 'numbers', 'key', 'vsdx', 'vsd', 'pub', 'djvu', 'xps', 'dxf'])
      expect(exts, ext).not.toContain(ext)
    expect(guide).not.toMatch(/^- (paged|cad|model):/m)
    expect(allRoutes(false).dxf).toBeUndefined()
    const cli = await run(['cad', 'read', 'plan.dxf', '--json'], { cwd: tempDir() })
    expect(cli.json().error).toBe('unknown_command')
  })

  it('on: the read tools, guide lines, categories and routes come back', async () => {
    const names = await toolNames(true)
    for (const tool of BETA_TOOLS) expect(names).toContain(tool)
    const registry = defaultRegistry(undefined, undefined, true)
    expect(registry.get('paged')).toBeDefined()
    expect(resolveTools(registry, undefined, undefined, true).map((t) => t.name)).toEqual(
      expect.arrayContaining(BETA_TOOLS),
    )
    expect(viewersGuide(true)).toContain('cad_read')
    const exts = categorised(exportGuide(true))
    for (const ext of ['pages', 'numbers', 'key', 'vsdx', 'pub', 'djvu', 'dxf'])
      expect(exts, ext).toContain(ext)
    expect(allRoutes(true).dxf).toEqual(['svg'])
  })
})
