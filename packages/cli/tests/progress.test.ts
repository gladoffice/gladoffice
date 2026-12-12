// SPDX-License-Identifier: Apache-2.0
// A long export's progress (docs/spec/video.md, 6, MP4 from the CLI and MCP;
// agent-connector.md, Results and errors). The exporter is stubbed and reports three frames,
// so no browser runs.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const MP4 = new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70])

vi.mock('../src/formats/headless-export', () => ({
  headlessExport: async (
    _input: string,
    _ctx: unknown,
    _fn: string,
    _opts: unknown,
    page: { onProgress?: (done: number, total: number) => void },
  ) => {
    for (const done of [1, 2, 3]) page.onProgress?.(done, 3)
    return {
      bytes: MP4,
      fonts: { missing: [] },
      made: {
        bytes: MP4.length,
        ext: 'mp4',
        notes: [],
        simplified: [],
        skipped: [],
        width: 320,
        height: 180,
        frames: 3,
        duration: 100,
        video: 'avc',
        audio: null,
        captions: false,
      },
    }
  },
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: '' }

async function film() {
  const dir = tempDir()
  const made = await run(
    ['design', 'create', '--blank', '320x180', '--out', 'clip.glad', '--json'],
    {
      cwd: dir,
      env,
    },
  )
  expect(made.code, made.stdout).toBe(0)
  return dir
}

describe('export progress', () => {
  it('--json prints progress events before the result, which stays the last line', async () => {
    const cwd = await film()
    const r = await run(['convert', 'clip.glad', '--to', 'mp4', '--json'], { cwd, env })
    expect(r.code, r.stdout).toBe(0)
    const lines = r.stdout.split('\n').map((l) => JSON.parse(l) as Record<string, unknown>)
    expect(lines.slice(0, -1)).toEqual(
      [1, 2, 3].map((done) => ({ event: 'progress', unit: 'frame', done, total: 3 })),
    )
    expect(lines.at(-1)).toMatchObject({ status: 'ok', tool: 'convert' })
    expect(lines.at(-1)).not.toHaveProperty('event')
  })

  it('without --json progress goes to stderr', async () => {
    const cwd = await film()
    const r = await run(['convert', 'clip.glad', '--to', 'mp4'], { cwd, env })
    expect(r.code, r.stderr).toBe(0)
    expect(r.stderr).toContain('frame 3/3')
    expect(r.stdout).not.toContain('frame 1/3')
  })

  it('the MCP server sends progress notifications to a client that asked for them', async () => {
    const cwd = await film()
    const ctx = createContext({ cwd, env, log: () => {} })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'progress', version: '0' })
    await client.connect(b)
    try {
      const seen: { progress: number; total?: number; message?: string }[] = []
      const result = await client.callTool(
        { name: 'convert', arguments: { file: 'clip.glad', to: 'mp4' } },
        undefined,
        { onprogress: (p) => seen.push(p) },
      )
      expect(result.isError ?? false, JSON.stringify(result.content)).toBe(false)
      // at most one notification a second, the first and the last count always (throttled)
      const counts = seen.map((p) => [p.progress, p.total])
      expect(counts[0]).toEqual([1, 3])
      expect(counts.at(-1)).toEqual([3, 3])
      expect(counts.map(([n]) => n)).toEqual([...new Set(counts.map(([n]) => n))].sort())
      expect(seen.at(-1)!.message).toBe('frame 3/3')
      // without a token the call answers as before
      const plain = await client.callTool({
        name: 'convert',
        arguments: { file: 'clip.glad', to: 'mp4', force: true },
      })
      expect(plain.isError ?? false, JSON.stringify(plain.content)).toBe(false)
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })
})
