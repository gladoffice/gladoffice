// SPDX-License-Identifier: Apache-2.0
// The CLI's decisions are the rules' (docs/spec/ai.md, Outside agents: CLI and MCP).
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

const pages = [
  { role: 'title', title: 'Solar for every roof', subtitle: 'Seed round, 2026' },
  { title: 'Why now', bullets: ['Panel prices fell 80%', 'Installers are idle'] },
  { title: 'Traction', stats: [{ value: '1,200', label: 'roofs' }] },
  { title: 'Thank you', contact: 'hello@sunroof.example' },
]
const DECK = 'presentation-alberta-living-ornament-g7026'

let sent: string[]
beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (url: string) => {
    sent.push(url)
    return new Response('{}', { status: 500 })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CLI decisions', () => {
  it('the CLI sends no decision request', async () => {
    const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', OPENROUTER_API_KEY: 'sk-test' }
    const found = await run(['design', 'search', 'annual report', '--kind', 'deck', '--json'], {
      env,
    })
    expect(found.code, found.stdout).toBe(0)
    expect(found.json().detail.hits.length).toBeGreaterThan(1)
    expect(found.json().detail).not.toHaveProperty('recommended')

    const dir = tempDir()
    const file = join(dir, 'deck.glad')
    const created = await run(
      ['design', 'create', '--blank', '1920x1080', '--kind', 'deck', '--out', file, '--json'],
      { env },
    )
    expect(created.code, created.stdout).toBe(0)
    const content = join(dir, 'content.json')
    writeFileSync(content, JSON.stringify({ pages }))
    const written = await run(
      ['design', 'write', file, '--content', content, '--template', DECK, '--json'],
      { env },
    )
    expect(written.code, written.stdout).toBe(0)
    expect(written.json().detail.roles).toEqual(['title', 'content', 'stats', 'closing'])
    expect(written.json().detail).not.toHaveProperty('decisions')
    expect(sent).toEqual([])
  })
})
