// SPDX-License-Identifier: Apache-2.0
// Every tool or op a CLI or MCP guide, hint or result names exists there (docs/spec/agent-editors.md,
// Guides per surface): an MCP tool, a gladoffice command, or an op (or field) of that domain. A
// name that is an op of another domain only (the app's edit_chart in the slides guide) is a fault.
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { camelCase, snakeCase } from '@gladoffice/platform/op-catalog'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import { DECK_TOOLS } from '../src/mcp/deck'
import { LIVE_STATIC_TOOLS } from '../src/mcp/live'
import { resolveTools } from '../src/mcp/tools'
import type { GuideDomain, OpCatalog } from '../src/op-catalog'
import { appToolNames } from './app-tool-names'
import { run, tempDir } from './helpers'
import { applyOps, businessDeck } from './slides-ops-helpers'

// every domain's guide, 3D too (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const T = 120_000
const DOMAINS: GuideDomain[] = [
  'docs',
  'sheets',
  'slides',
  'design',
  'text',
  'music',
  '3d',
  'svg',
  'audio',
  'subtitles',
  'image',
]
const SURFACES = ['cli', 'mcp'] as const

const registry = defaultRegistry(true, true)
const resolvedTools = resolveTools(registry, true, true)
// live_connect adds the app's live tools (the API snapshot), live_tab_execute among them
const LIVE_TOOLS = Object.keys(
  (
    JSON.parse(readFileSync(join(import.meta.dirname, '..', 'api', 'live-tools.json'), 'utf8')) as {
      live_tools: object
    }
  ).live_tools,
)
const TOOLS = new Set([
  ...resolvedTools.map((t) => t.name),
  ...DECK_TOOLS.map((t) => t.name),
  ...LIVE_STATIC_TOOLS,
  ...LIVE_TOOLS,
])
const COMMANDS = new Set(registry.list().map((d) => d.name))

/** a name shaped like a tool or an op: snake_case, or camelCase with an inner capital */
const NAMEISH = /^(?:[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[a-z]+[A-Z][A-Za-z0-9]*)$/

/** the app assistants' tool names, matched anywhere in a text */
const APP_TOOLS = appToolNames()

/**
 * The names a text points an agent at: after "use" or "call" (with or without "the" and
 * backticks), before "tool", and any app assistant's tool name.
 */
function namedTools(text: string): string[] {
  const out = new Set<string>()
  const patterns = [
    /\b(?:use|call|run)\s+(?:the\s+)?`?([A-Za-z][A-Za-z0-9_]*)`?/g,
    /`?([A-Za-z][A-Za-z0-9_]*)`?\s+tool\b/g,
  ]
  for (const re of patterns)
    for (const [, name] of text.matchAll(re)) if (NAMEISH.test(name!)) out.add(name!)
  for (const name of APP_TOOLS)
    if (new RegExp(`(?<![\\w.-])${name}(?![\\w-])`).test(text)) out.add(name)
  return [...out]
}

/** the names a domain's texts may use: its ops and their fields, every MCP tool and command */
function vocabulary(catalog: OpCatalog): Set<string> {
  const names = new Set<string>([...TOOLS, ...COMMANDS])
  for (const tool of resolvedTools) for (const param of tool.params) names.add(param.key)
  const walk = (schema: unknown): void => {
    if (Array.isArray(schema)) return schema.forEach(walk)
    if (!schema || typeof schema !== 'object') return
    for (const [key, value] of Object.entries(schema)) {
      if (key === 'properties' && value && typeof value === 'object')
        for (const field of Object.keys(value)) names.add(field)
      walk(value)
    }
  }
  for (const e of catalog.ops) {
    // a name the alias layer reads as the op works as well (docs/spec/agent-editors.md, Op aliases)
    for (const name of [e.op, snakeCase(e.op), camelCase(e.op), ...(e.aliases ?? [])])
      names.add(name)
    walk(e.schema)
  }
  return names
}

const catalogs = new Map<GuideDomain, OpCatalog>()
async function catalogOf(domain: GuideDomain): Promise<OpCatalog> {
  if (!catalogs.has(domain)) catalogs.set(domain, await loadCatalog(domain))
  return catalogs.get(domain)!
}

/** the names in `text` that `domain`'s vocabulary lacks, each with where it was found */
async function unknownNames(domain: GuideDomain, where: string, text: string): Promise<string[]> {
  const known = vocabulary(await catalogOf(domain))
  return namedTools(text)
    .filter((name) => !known.has(name))
    .map((name) => `${where}: ${name}`)
}

describe('names in guides, hints and results', () => {
  it('finds tool and op names in prose', () => {
    expect(
      namedTools(
        'use the `edit_chart` tool; use get_document_context if needed; call `slides_read`; use a list',
      ).sort(),
    ).toEqual(['edit_chart', 'get_document_context', 'slides_read'])
    expect(namedTools('(restyle_design maps a design onto a palette)')).toEqual(['restyle_design'])
  })

  it(
    'every guide of every domain and group names only tools and ops that exist there',
    async () => {
      const found: string[] = []
      for (const domain of DOMAINS) {
        const catalog = await catalogOf(domain)
        const topics: string[][] = [[], ['--index'], ...catalog.groups.map((g) => [g.name])]
        if (domain === 'slides') topics.push(['design'], ['spec'])
        if (domain === 'design') topics.push(['design'], ['check'], ['video-motion'])
        if (domain === '3d') topics.push(['recipe'], ['gallery'])
        for (const surface of SURFACES)
          for (const topic of topics) {
            const r = await run(['guide', domain, ...topic, '--surface', surface])
            const where = `${surface} guide ${domain} ${topic.join(' ')}`
            expect(r.code, `${where}: ${r.stderr}`).toBe(0)
            found.push(...(await unknownNames(domain, where, r.stdout)))
          }
      }
      expect([...new Set(found)]).toEqual([])
    },
    T,
  )

  it(
    'hints in apply results and check findings name only tools and ops that exist there',
    async () => {
      const found: string[] = []
      const dir = tempDir()
      // docs: a write's record (the app's records point at its own reading tool)
      const docx = join(dir, 'doc.docx')
      writeFileSync(
        docx,
        readFileSync(
          resolve(
            __dirname,
            '../../../apps/docs/tests/pagination-corpus/docx/01-simple-english.docx',
          ),
        ),
      )
      const docsOps = join(dir, 'docs-ops.json')
      writeFileSync(
        docsOps,
        JSON.stringify([
          { op: 'insert_content', afterBlockIndex: 0, html: '<p>Inserted.</p>' },
          { op: 'replace_blocks', startBlockIndex: 1, endBlockIndex: 1, html: '<p>Replaced.</p>' },
        ]),
      )
      const docs = await run(['docs', 'apply', docx, '--ops', docsOps, '--json'])
      found.push(...(await unknownNames('docs', 'docs apply', docs.stdout)))

      // slides: a rejected chart edit's usage
      const { file } = businessDeck()
      const slides = await applyOps(file, [{ op: 'setChart', target: { slide: 0, el: 'e_2' } }])
      found.push(...(await unknownNames('slides', 'slides apply setChart', slides.stdout)))

      // design: the colour finding's fix
      const glad = join(dir, 'poster.glad')
      await run(['design', 'create', '--blank', '1080x1080', '--out', glad, '--json'])
      const hues = ['#d62828', '#f77f00', '#fcbf49', '#2a9d8f', '#1d4ed8', '#7b2cbf']
      const designOps = join(dir, 'design-ops.json')
      writeFileSync(
        designOps,
        JSON.stringify(
          hues.map((fill, i) => ({
            op: 'addElement',
            page: 0,
            element: {
              type: 'shape',
              id: `s${i}`,
              x: 60 + i * 160,
              y: 400,
              width: 140,
              height: 140,
              fill,
            },
          })),
        ),
      )
      await run(['design', 'apply', glad, '--ops', designOps, '--json'])
      const check = await run(['design', 'check', glad, '--json'])
      found.push(...(await unknownNames('design', 'design check', check.stdout)))

      expect([...new Set(found)]).toEqual([])
    },
    T,
  )
})
