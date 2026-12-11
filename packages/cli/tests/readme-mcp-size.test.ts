// SPDX-License-Identifier: Apache-2.0
// The README's MCP paragraph states the tool list's size; measured here so it cannot go stale.
import { readFileSync } from 'node:fs'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { expect, it } from 'vitest'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'

async function measured(installed: boolean): Promise<{ tools: number; kb: number }> {
  const ctx = createContext({ cwd: tempDir(), env: { ...process.env }, log: () => {} })
  const libraries = {
    templates: installed,
    music: installed,
    pictures: installed,
    svgAssets: installed,
  }
  const server = await createMcpServer(ctx, { libraries })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(b)
  try {
    const list = await client.listTools()
    return { tools: list.tools.length, kb: Buffer.byteLength(JSON.stringify(list)) / 1000 }
  } finally {
    await client.close()
    disposeContext(ctx)
  }
}

it("the README states the MCP tool list's count and size as measured", async () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\s+/g, ' ')
  const stated =
    /(\d+) tools and about (\d+) KB with every library, (\d+) tools and about (\d+) KB in the npm package/.exec(
      readme,
    )
  expect(stated, 'the README sentence').not.toBeNull()
  const [full, npm] = [await measured(true), await measured(false)]
  expect(Number(stated![1]), JSON.stringify({ full, npm })).toBe(full.tools)
  expect(readme).toMatch(
    /in the npm package, which carries no template, picture, music or SVG asset library/,
  )
  expect(Number(stated![3])).toBe(npm.tools)
  // a few words more or less in a tool text do not make the README wrong
  expect(Math.abs(Number(stated![2]) - full.kb), `${full.kb} KB`).toBeLessThan(3)
  expect(Math.abs(Number(stated![4]) - npm.kb), `${npm.kb} KB`).toBeLessThan(3)
}, 120_000)
