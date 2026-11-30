// SPDX-License-Identifier: Apache-2.0
// The catalogue and its sources (docs/spec/scene3d.md, Model library). These read only
// files in git: the GLBs and thumbnails are fetched separately and may be absent.
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  loadCatalogue,
  MODEL_CATEGORIES,
  MODEL_SOURCES,
  modelUrl,
  thumbUrl,
  type ModelCatalogue,
} from '../src/index'

const packageFile = (path: string) => new URL(`../${path}`, import.meta.url)
const catalogue = JSON.parse(readFileSync(packageFile('catalogue.json'), 'utf8')) as ModelCatalogue
const sources = readFileSync(packageFile('SOURCES.md'), 'utf8')
/** the pack ids of SOURCES.md's table of packs taken: the first cell, in backticks */
const listedPacks = new Set(
  sources
    .slice(sources.indexOf('## Packs taken'), sources.indexOf('## Packs left out'))
    .split('\n')
    .map((line) => /^\| `([a-z0-9-]+)` +\|/.exec(line)?.[1])
    .filter((id): id is string => !!id),
)
const HOSTS: Record<string, RegExp> = {
  gladoffice:
    /^https:\/\/github\.com\/gladoffice\/gladoffice\/tree\/main\/tools\/model-library\/sources$/,
  kenney: /^https:\/\/kenney\.nl\/assets\/[a-z0-9-]+$/,
  polyhaven: /^https:\/\/polyhaven\.com\/a\/[A-Za-z0-9_-]+$/,
}

describe('catalogue', () => {
  it('every catalogue entry is CC0 with a source URL and an existing pack in SOURCES.md', () => {
    expect(catalogue.version).toBe(1)
    expect(catalogue.categories).toEqual([...MODEL_CATEGORIES])
    const packs = new Map(catalogue.packs.map((pack) => [pack.id, pack]))
    expect(packs.size).toBe(catalogue.packs.length)
    for (const pack of catalogue.packs) {
      expect(pack.licence, pack.id).toBe('CC0-1.0')
      expect(listedPacks.has(pack.id), `${pack.id} in SOURCES.md`).toBe(true)
      expect(pack.licenceFile).toBe(`licences/${pack.id}.txt`)
      const text = readFileSync(packageFile(pack.licenceFile), 'utf8')
      expect(text, pack.licenceFile).toMatch(/CC0|Creative Commons Zero|publicdomain\/zero/i)
      expect(pack.url, pack.id).toMatch(/^https:\/\//)
      expect(pack.downloaded, pack.id).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    for (const entry of catalogue.models) {
      expect(entry.licence, entry.id).toBe('CC0-1.0')
      expect(MODEL_SOURCES, entry.id).toContain(entry.source)
      expect(packs.get(entry.pack)?.source, `${entry.id} pack`).toBe(entry.source)
      expect(listedPacks.has(entry.pack), `${entry.id} pack in SOURCES.md`).toBe(true)
      expect(entry.sourceUrl, entry.id).toMatch(HOSTS[entry.source]!)
      expect(entry.sourceId, entry.id).not.toBe('')
      expect(entry.author, entry.id).not.toBe('')
    }
  })

  it('every catalogue file path and thumbnail path is unique and well formed', () => {
    const ids = new Set<string>()
    const files = new Set<string>()
    const thumbs = new Set<string>()
    for (const entry of catalogue.models) {
      expect(entry.id).toMatch(/^(gladoffice|kenney|polyhaven)-[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(entry.file, entry.id).toBe(`models/${entry.id}.glb`)
      expect(entry.thumb, entry.id).toBe(`thumbs/${entry.id}.webp`)
      for (const [set, value] of [
        [ids, entry.id],
        [files, entry.file],
        [thumbs, entry.thumb],
      ] as const) {
        expect(set.has(value), `${value} once`).toBe(false)
        set.add(value)
      }
      expect(MODEL_CATEGORIES, entry.id).toContain(entry.category)
      expect(entry.name.trim(), entry.id).not.toBe('')
      for (const tag of entry.tags) expect(tag, entry.id).toBe(tag.toLowerCase().trim())
      expect(entry.bytes, entry.id).toBeGreaterThan(0)
      expect(entry.bytes, entry.id).toBeLessThanOrEqual(2_000_000)
      expect(entry.triangles, entry.id).toBeGreaterThan(0)
      expect(entry.size, entry.id).toHaveLength(3)
      for (const side of entry.size) expect(side, entry.id).toBeGreaterThanOrEqual(0)
      // a file that is fetched has the size the catalogue records
      const glb = packageFile(`files/${entry.file}`)
      if (existsSync(glb)) expect(readFileSync(glb).length, entry.id).toBe(entry.bytes)
    }
    // in id order, so diffs stay readable and search ties are stable
    const order = catalogue.models.map((entry) => entry.id)
    expect(order).toEqual([...order].sort())
  })

  it('loads the catalogue once and resolves files inside the package without a site', async () => {
    const first = loadCatalogue()
    expect(loadCatalogue()).toBe(first)
    const loaded = await first
    expect(loaded.models.length).toBe(catalogue.models.length)
    const entry = { file: 'models/kenney-x.glb', thumb: 'thumbs/kenney-x.webp' }
    expect(modelUrl(entry)).toBe(packageFile('files/models/kenney-x.glb').href)
    expect(thumbUrl(entry)).toBe(packageFile('files/thumbs/kenney-x.webp').href)
  })
})
