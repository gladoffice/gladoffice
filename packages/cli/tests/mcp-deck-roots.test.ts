// SPDX-License-Identifier: Apache-2.0
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createContext, disposeContext, runJson, type McpContext } from '../src/mcp/run'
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
    expect(result.error?.code).toBe('outside_allowed_roots')
    expect(readFileSync(target, 'utf8')).toBe('keep me')
  })

  it('creates nothing through a style sheet linked to a missing file', async () => {
    const { outside, deck, ctx } = setup()
    const target = join(outside, 'created.txt')
    symlinkSync(target, join(deck, 'style.md'))
    const result = await runDeckTool(tool('deck_start'), { dir: deck, style, outline }, ctx)
    expect(result.error).toBeDefined()
    expect(existsSync(target)).toBe(false)
  })

  it('refuses a pages folder linked out of the roots', async () => {
    const { outside, deck, ctx } = setup()
    symlinkSync(outside, join(deck, 'pages'))
    const result = await runDeckTool(tool('deck_start'), { dir: deck, style, outline }, ctx)
    expect(result.error?.code).toBe('outside_allowed_roots')
    expect(existsSync(join(outside, 'outline.json'))).toBe(false)
  })
})

// docs/spec/agent-editors.md, Slides charts and tables for outside agents
describe('deck tools build native charts and tables', () => {
  it('deck_page keeps a page with a native chart and deck_build lands it', async () => {
    const { deck, ctx } = setup()
    const dataOutline = {
      core_hook: 'Less waste, more bread',
      pages: [
        entry('Traction', 'data', 'chart_with_insight'),
        entry('Plans', 'data', 'two_by_two_grid'),
      ],
    }
    const start = await runDeckTool(
      tool('deck_start'),
      { dir: deck, style, outline: dataOutline },
      ctx,
    )
    expect(start.error, JSON.stringify(start.error)).toBeUndefined()
    const heading = (t: string) => ({
      type: 'text',
      x: 80,
      y: 40,
      w: 800,
      h: 60,
      paragraphs: [{ runs: [{ text: t, sizePt: 32, color: '#1B2A41' }] }],
    })
    const chartPage = {
      title: 'Traction',
      type: 'data',
      layout: 'chart_with_insight',
      elements: [
        heading('Traction'),
        {
          type: 'chart',
          kind: 'bar',
          x: 80,
          y: 140,
          w: 720,
          h: 480,
          categories: ['Q1', 'Q2', 'Q3', 'Q4'],
          series: [{ name: 'Waste (kg)', values: [400, 330, 280, 240] }],
          colors: ['#E07A5F'],
          color: '#1B2A41',
          dataLabels: true,
        },
      ],
    }
    const p0 = await runDeckTool(tool('deck_page'), { dir: deck, index: 0, page: chartPage }, ctx)
    expect(p0.error, JSON.stringify(p0.error)).toBeUndefined()
    expect(JSON.stringify(p0.ok?.detail)).not.toContain('unknown')

    const unknown = await runDeckTool(
      tool('deck_page'),
      {
        dir: deck,
        index: 1,
        page: {
          ...chartPage,
          title: 'Plans',
          layout: 'two_by_two_grid',
          elements: [heading('Plans'), { type: 'connector', x: 0, y: 0, w: 9, h: 9 }],
        },
      },
      ctx,
    )
    expect(unknown.error?.message).toContain('unknown type "connector"')
    expect(existsSync(join(deck, 'pages', '02.json'))).toBe(false)

    const tablePage = {
      title: 'Plans',
      type: 'data',
      layout: 'two_by_two_grid',
      elements: [
        heading('Plans'),
        {
          type: 'table',
          x: 80,
          y: 140,
          w: 800,
          h: 180,
          rows: [
            ['Plan', 'Price'],
            ['Basic', '$10'],
            ['Team', '$40'],
          ],
          headerFill: '#1B2A41',
          headerColor: '#FFFFFF',
        },
      ],
    }
    const p1 = await runDeckTool(tool('deck_page'), { dir: deck, index: 1, page: tablePage }, ctx)
    expect(p1.error, JSON.stringify(p1.error)).toBeUndefined()
    // what the pages written so far use (docs/spec/agent-editors.md, What the pages use)
    const { used } = p1.ok!.detail as { used: { pages: string[] } }
    expect(used.pages).toHaveLength(2)
    expect(used.pages[0]).toMatch(/^0: title .*chart/)
    expect(used.pages[1]).toMatch(/^1: title .*table/)

    const built = await runDeckTool(tool('deck_build'), { dir: deck }, ctx)
    expect(built.error, JSON.stringify(built.error)).toBeUndefined()
    const read = await runJson(['slides', 'read', join(deck, 'deck.pptx'), '--full'], ctx)
    const pages = (read.ok!.detail as { pages: { elements: { type: string }[] }[] }).pages
    const kinds = pages.map((p) => p.elements.map((e) => e.type))
    expect(kinds[0]).toContain('chart')
    expect(kinds[1]).toContain('table')
    expect(JSON.stringify(pages[1])).toContain('Basic')

    // page 100 comes after page 11
    const folder = join(deck, 'pages')
    copyFileSync(join(folder, '02.json'), join(folder, '100.json'))
    copyFileSync(join(folder, '01.json'), join(folder, '11.json'))
    const again = await runDeckTool(
      tool('deck_page'),
      { dir: deck, index: 1, page: tablePage },
      ctx,
    )
    const late = (again.ok!.detail as { used: { pages: string[] } }).used.pages
    expect(late[2]).toMatch(/chart/)
    expect(late[3]).toMatch(/table/)
  }, 60_000)
})
