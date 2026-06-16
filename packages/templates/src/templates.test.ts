import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import MiniSearch from 'minisearch'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')

const files = readdirSync(templatesDir).filter((f) => f.endsWith('.json'))
const templates = files.map((f) => ({
  file: f,
  data: JSON.parse(readFileSync(join(templatesDir, f), 'utf8')),
}))
const index = JSON.parse(readFileSync(join(here, 'index.json'), 'utf8')) as {
  id: string
  name: string
  tags: string[]
  category: string
}[]

describe('template catalog', () => {
  it('index.json is in sync with template files', () => {
    const fileIds = new Set(files.map((f) => f.replace(/\.json$/, '')))
    const indexIds = new Set(index.map((m) => m.id))
    expect(indexIds).toEqual(fileIds)
  })

  it('every template id matches its filename and is unique', () => {
    const seen = new Set<string>()
    for (const { file, data } of templates) {
      expect(data.id).toBe(file.replace(/\.json$/, ''))
      expect(seen.has(data.id)).toBe(false)
      seen.add(data.id)
    }
  })

  it('every template has searchable metadata', () => {
    for (const { file, data } of templates) {
      expect(data.tags.length, file).toBeGreaterThanOrEqual(3)
      expect(data.palette.length, file).toBeGreaterThanOrEqual(2)
      expect(data.pages.length, file).toBeGreaterThanOrEqual(1)
    }
  })

  it('every template (and index entry) is stamped with an author', () => {
    for (const { file, data } of templates) {
      expect(typeof data.author, file).toBe('string')
      expect(data.author.length, file).toBeGreaterThanOrEqual(2)
    }
    for (const meta of index) {
      expect(typeof (meta as { author?: string }).author, meta.id).toBe('string')
    }
  })
})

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
    // one-character typo in a known word (within fuzzy 0.2 for 5+ letters)
    const word = index
      .flatMap((t) => t.name.split(' '))
      .find((w) => /^[A-Za-z]{6,}$/.test(w))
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
