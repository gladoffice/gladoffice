// SPDX-License-Identifier: Apache-2.0
// Colorize ships in Beta (docs/spec/image-editor.md, Colorize): the CLI and the MCP server follow
// the app's switch (`colorizeShipped`, GLADOFFICE_COLORIZE). Off, nothing names the op and a
// call is refused as an unknown op is; on, the guide lists it and image apply refuses it with
// where it runs. Vitest sees no value, so each test sets the switch.
import { existsSync, writeFileSync } from 'node:fs'
import { COLORIZE_MODEL_FILE } from '@gladoffice/cutout/folder'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { esbuildOptions } from '../build.mjs'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }

function png(dir: string): string {
  const p = new PNG({ width: 4, height: 4 })
  p.data.fill(128)
  const path = join(dir, 'grey.png')
  writeFileSync(path, PNG.sync.write(p))
  return path
}

async function applyOp(op: string) {
  const dir = tempDir()
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op }]))
  const r = await run(['image', 'apply', png(dir), '--ops', ops, '--json'], { cwd: dir, env })
  const error = JSON.parse(r.stdout || r.stderr)
  return { exit: r.code, code: error.code, failure: error.detail?.failures?.[0] }
}

async function guide(...topic: string[]) {
  const r = await run(['guide', 'image', ...topic], { cwd: tempDir(), env })
  return r.stdout
}

async function withMcp<T>(use: (client: Client) => Promise<T>): Promise<T> {
  const ctx = createContext({ cwd: tempDir(), env, log: () => {} })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(b)
  try {
    return await use(client)
  } finally {
    await client.close()
    disposeContext(ctx)
  }
}

const text = (r: Awaited<ReturnType<Client['callTool']>>) =>
  (r.content as { type: string; text?: string }[]).map((c) => c.text ?? '').join('\n')

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('colorize follows the app switch in the CLI', () => {
  it('the CLI build has colorize off unless GLADOFFICE_COLORIZE is on and its pack is there, as the web build', () => {
    const value = () => esbuildOptions().define?.['import.meta.env.GLADOFFICE_COLORIZE']
    vi.stubEnv('GLADOFFICE_COLORIZE', '')
    expect(value()).toBe('"off"')
    vi.stubEnv('GLADOFFICE_COLORIZE', 'on')
    const pack = existsSync(join(import.meta.dirname, '../../cutout/colorize', COLORIZE_MODEL_FILE))
    expect(value()).toBe(pack ? '"on"' : '"off"')
  })

  it('off: the guide and help name no colorize, and image apply refuses it as an unknown op', async () => {
    vi.stubEnv('GLADOFFICE_COLORIZE', 'off')
    expect(await guide()).not.toMatch(/coloriz/i)
    expect(await guide('picture')).not.toMatch(/coloriz/i)
    const help = await run(['image', 'apply', '--help'], { cwd: tempDir(), env })
    expect(help.stdout + help.stderr).not.toMatch(/coloriz/i)
    const unknown = await applyOp('notAnImageOp')
    const colorize = await applyOp('colorize')
    expect(colorize.exit).toBe(unknown.exit)
    expect(colorize.code).toBe(unknown.code)
    expect(colorize.failure.code).toBe(unknown.failure.code)
    expect(colorize.failure.message).toMatch(/unknown op "colorize"/)
  })

  it('on: the guide lists colorize and image apply refuses it with where it runs', async () => {
    vi.stubEnv('GLADOFFICE_COLORIZE', 'on')
    expect(await guide()).toMatch(/colorize/)
    expect(await guide('picture')).toMatch(/^ {2}colorize — not available headless/m)
    const colorize = await applyOp('colorize')
    expect(colorize.code).toBe('unavailable')
    expect(colorize.failure).toMatchObject({ op: 'colorize', needs: 'model' })
  })
})

describe('colorize follows the app switch in the MCP server', () => {
  it('off: no tool, schema or guide names colorize, and image_apply refuses it as an unknown op', async () => {
    vi.stubEnv('GLADOFFICE_COLORIZE', 'off')
    await withMcp(async (client) => {
      expect(JSON.stringify((await client.listTools()).tools)).not.toMatch(/coloriz/i)
      const picture = await client.callTool({
        name: 'guide',
        arguments: { domain: 'image', topic: 'picture' },
      })
      expect(text(picture)).not.toMatch(/coloriz/i)
      const dir = tempDir()
      const r = await client.callTool({
        name: 'image_apply',
        arguments: { file: png(dir), ops: [{ op: 'colorize' }] },
      })
      expect(r.isError).toBe(true)
      expect(text(r)).toContain('"code":"unknown_op"')
      expect(text(r)).toContain('rejected: unknown op \\"colorize\\"')
    })
  })

  it('on: the guide lists colorize and image_apply refuses it with where it runs', async () => {
    vi.stubEnv('GLADOFFICE_COLORIZE', 'on')
    await withMcp(async (client) => {
      const picture = await client.callTool({
        name: 'guide',
        arguments: { domain: 'image', topic: 'picture' },
      })
      expect(text(picture)).toMatch(/^ {2}colorize — not available headless/m)
      const dir = tempDir()
      const r = await client.callTool({
        name: 'image_apply',
        arguments: { file: png(dir), ops: [{ op: 'colorize' }] },
      })
      expect(r.isError).toBe(true)
      expect(text(r)).toContain('"code":"unavailable"')
      expect(text(r)).toContain('live_tab_execute')
    })
  })
})
