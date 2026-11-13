// SPDX-License-Identifier: Apache-2.0
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { DECK_TOOLS, runDeckTool } from '../src/mcp/deck'
import { tempDir } from './helpers'

// Security review 2026-11-13: the deck tools check the deck folder against
// GLADOFFICE_ALLOWED_ROOTS; a link inside it must not carry a write out of the roots.
const tool = (name: string) => DECK_TOOLS.find((t) => t.name === name)!
const entry = (title: string, type: string, layout: string) => ({
  title,
  type,
  layout,
  brief: `${title}: waste fell 40% and revenue grew 6% in the six months to September 2026.`,
  image_queries: [],
})
const outline = {
  core_hook: 'Less waste, more bread',
  pages: [
    entry('Less waste, more bread', 'cover', 'cover_typography_hero'),
    entry('Thank you', 'closing', 'closing_cta'),
  ],
}
const style = '# Style\n\nPalette: #1B2A41 text on #FFFFFF, accent #E07A5F.\nFonts: Inter.'

let ctx: McpContext | undefined
afterEach(() => {
  if (ctx) disposeContext(ctx)
  ctx = undefined
})
function setup() {
  const root = tempDir()
  const outside = tempDir()
  ctx = createContext({
    cwd: root,
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: root },
    log: () => {},
  })
  const deck = join(root, 'deck')
  mkdirSync(deck)
  return { root, outside, deck, ctx }
}

describe.skipIf(process.platform === 'win32')('deck tools stay inside the allowed roots', () => {
  it('refuses a style sheet linked out of the roots', async () => {
    const { outside, deck, ctx } = setup()
    const target = join(outside, 'victim.txt')
    writeFileSync(target, 'keep me')
    symlinkSync(target, join(deck, 'style.md'))
    const result = await runDeckTool(tool('deck_start'), { dir: deck, style, outline }, ctx)
    expect(result.error?.error).toBe('outside_allowed_roots')
    expect(readFileSync(target, 'utf8')).toBe('keep me')
  })

  it('refuses a pages folder linked out of the roots', async () => {
    const { outside, deck, ctx } = setup()
    symlinkSync(outside, join(deck, 'pages'))
    const result = await runDeckTool(tool('deck_start'), { dir: deck, style, outline }, ctx)
    expect(result.error?.error).toBe('outside_allowed_roots')
    expect(existsSync(join(outside, 'outline.json'))).toBe(false)
  })
})
