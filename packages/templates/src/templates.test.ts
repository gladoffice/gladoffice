// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import MiniSearch from 'minisearch'
// shared with the CLI validator (scripts/validate.mjs) so rules never drift
import {
  SIZE_PENDING,
  categorySizeProblem,
  loadCatalog,
  validateTemplate,
} from '../scripts/validate-core.mjs'
// pieces of one path (svg-asset-library.md, 13): needs the editor's path code (TypeScript)
import { windingProblems } from '../tools/fix-winding'
// figures as the library draws them (svg-asset-library.md, 13): needs the git-ignored asset
// library, skipped without it; the templates being re-cast wait in FIGURE_PENDING
import { figureProblems, libraryAssets } from '../tools/figure-check'
import { FIGURE_PENDING } from '../tools/lib/figure-pending.mjs'
const svgLibrary = libraryAssets()

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')

const files = readdirSync(templatesDir)
  .filter((f) => f.endsWith('.json'))
  .sort()
const templates = files.map((f) => ({
  file: f,
  data: JSON.parse(readFileSync(join(templatesDir, f), 'utf8')),
}))
import { TEST_INDEX as index, TEST_SEARCH } from './test-catalog'

const catalog = loadCatalog()

// ── one test case per template (every single template is exercised) ──────────
describe('every template passes full schema + catalog + script-coverage validation', () => {
  it.each(templates.map((t) => [t.file, t.data] as const))('%s', (file, data) => {
    const errors = [
      ...validateTemplate(data, file, catalog),
      ...windingProblems(data),
      ...(FIGURE_PENDING.has(data.id) ? [] : figureProblems(data, svgLibrary)),
    ]
    expect(errors, `${file}\n  - ${errors.join('\n  - ')}`).toEqual([])
  })
})

// ── catalog-wide invariants ──────────────────────────────────────────────────
describe('template catalog', () => {
  it('has a healthy number of templates', () => {
    expect(templates.length).toBeGreaterThan(50)
  })

  it('every asset file is registered and every registered asset has a file', () => {
    const assets = catalog.ASSETS
    for (const name of assets.files.keys()) expect(assets.manifest[name], name).toBeDefined()
    for (const name of Object.keys(assets.manifest)) expect(assets.files.has(name), name).toBe(true)
  })

  it('featured.json only names existing templates of the right category', async () => {
    const featured = JSON.parse(readFileSync(join(here, 'featured.json'), 'utf8')) as Record<
      string,
      string[]
    >
    const byId = new Map(index.map((m) => [m.id, m]))
    for (const [shelf, ids] of Object.entries(featured)) {
      for (const id of ids) {
        expect(byId.has(id), `${shelf}: ${id}`).toBe(true)
        if (shelf !== 'more') expect(byId.get(id)!.category, id).toBe(shelf)
      }
    }
    const moreCats = featured.more.map((id) => byId.get(id)!.category)
    expect(new Set(moreCats).size).toBe(moreCats.length)
  })

  it('category metadata marks long, scrolling pages; every website scrolls', () => {
    for (const m of index as unknown as { id: string; category: string; scroll?: boolean }[]) {
      expect(typeof m.scroll, m.id).toBe('boolean')
      if (m.category === 'website') expect(m.scroll, m.id).toBe(true)
    }
  })

  it('category metadata carries images (filled frames) separately from photos (empty frames)', () => {
    for (const m of index as unknown as { id: string; photos?: number; images?: number }[]) {
      expect(typeof m.photos, m.id).toBe('number')
      expect(typeof m.images, m.id).toBe('number')
    }
  })

  it('category metadata is in sync with template files', () => {
    const fileIds = new Set(files.map((f) => f.replace(/\.json$/, '')))
    const indexIds = new Set(index.map((m) => m.id))
    expect(indexIds).toEqual(fileIds)
  })

  it('every template id matches its filename and is unique', () => {
    const seen = new Set<string>()
    for (const { file, data } of templates) {
      expect(data.id, file).toBe(file.replace(/\.json$/, ''))
      expect(seen.has(data.id), `duplicate id ${data.id}`).toBe(false)
      seen.add(data.id)
    }
  })

  it('every template (and index entry) is stamped with an author', () => {
    for (const { file, data } of templates) {
      expect(typeof data.author, file).toBe('string')
      expect(data.author.length, file).toBeGreaterThanOrEqual(2)
    }
    for (const meta of index) {
      expect(typeof meta.author, meta.id).toBe('string')
    }
  })

  // docs/spec/template-semantics.md, Sizes by category: the pending list names the templates
  // that break the rule, no more (a fixed, moved or renamed one leaves it) and no fewer
  it('the templates that break their category size are exactly the pending ones', () => {
    const breaking = templates.filter(({ data }) => categorySizeProblem(data)).map((t) => t.data.id)
    expect(breaking.sort()).toEqual([...SIZE_PENDING.keys()].sort())
  })

  it('every category referenced by a template is a known category', () => {
    for (const { file, data } of templates) {
      expect(catalog.CATEGORIES.has(data.category), `${file}: ${data.category}`).toBe(true)
    }
  })
})

// ── search behaviour (MiniSearch, mirrors TemplatesPage config) ──────────────
describe('search behaviour (MiniSearch, mirrors TemplatesPage config)', () => {
  const mini = new MiniSearch({
    fields: ['name', 'tagsText', 'category', 'description'],
    storeFields: ['id'],
    searchOptions: { boost: { name: 3, tagsText: 2 }, prefix: true, fuzzy: 0.2 },
  })
  mini.addAll(index.map((t) => ({ ...t, tagsText: t.tags.join(' ') })))

  it('finds templates by tag', () => {
    const tagged = index.find((t) => t.tags.length > 0)!
    const hits = mini.search(tagged.tags[0])
    expect(hits.length).toBeGreaterThan(0)
  })

  it('tolerates typos (fuzzy)', () => {
    const word = index.flatMap((t) => t.name.split(' ')).find((w) => /^[A-Za-z]{6,}$/.test(w))
    if (!word) return
    const typo = word.slice(0, 2) + 'x' + word.slice(3)
    const hits = mini.search(typo)
    expect(hits.length).toBeGreaterThan(0)
  })

  it('prefix-matches partial queries', () => {
    const word = index[0].name.split(' ')[0]
    const hits = mini.search(word.slice(0, Math.max(3, word.length - 2)))
    expect(hits.length).toBeGreaterThan(0)
  })
})

describe('catalog payloads', () => {
  // docs/spec/quality.md (Budgets): the budgets are per category (catalog.test.ts), with no
  // ceiling over all categories
  it('puts heavy search fields in category search data, one entry per template', () => {
    const data = TEST_SEARCH.extras as Record<string, { x?: string }>
    expect(Object.keys(data).sort()).toEqual(index.map((m) => m.id).sort())
    for (const [id, e] of Object.entries(data))
      expect((e.x ?? '').length, id).toBeLessThanOrEqual(200)
  }, 30_000)
  it('light index has no descriptions or i18n tags', () => {
    for (const m of index as unknown as {
      description?: string
      i18n?: Record<string, { tags?: unknown; description?: unknown }>
    }[]) {
      expect(m.description).toBeUndefined()
      for (const loc of Object.values(m.i18n ?? {})) {
        expect(loc.tags).toBeUndefined()
        expect(loc.description).toBeUndefined()
      }
    }
  })
})
