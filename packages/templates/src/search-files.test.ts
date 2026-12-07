// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants, gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import {
  Stager,
  styleWords,
  toIndexed,
  type SearchResources,
} from '@gladoffice/artboard/search/stage-core.mjs'
import { decodeWords, decodeCjk, idsFingerprint } from '@gladoffice/artboard/search/staged-file.mjs'
import type { TemplateMeta } from '@gladoffice/artboard/model'
import { buildSearchIndexFiles } from '../scripts/search-index.mjs'
import { CATALOGUE_BUDGETS } from '../scripts/catalog-files.mjs'
import { decodeSummary, type Columns } from '../scripts/summary-core.mjs'

const src = fileURLToPath(new URL('.', import.meta.url))
const read = (path: string) => readFileSync(new URL(path, import.meta.url))
const summary = decodeSummary(JSON.parse(read('./index.json').toString()) as Columns)
const categories = [...new Set(summary.map((m) => m.category))]

it(
  'the search index files built from the text decode to what the text stages',
  { timeout: 180_000 },
  () => {
    const files = buildSearchIndexFiles(src)
    expect([...files.keys()].sort()).toEqual(
      categories.flatMap((c) => [c + '.idx', c + '.cjk', c + '.tags.json']).sort(),
    )
    // the gzip files as served, JSON at Brotli 11 (CATALOGUE_BUDGETS)
    for (const [name, bytes] of files)
      expect(
        name.endsWith('.json')
          ? brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length
          : bytes.length,
        name,
      ).toBeLessThanOrEqual(CATALOGUE_BUDGETS.search)
    for (const category of categories) {
      const metas: TemplateMeta[] = JSON.parse(read(`./catalog/${category}.json`).toString())
      const resources: SearchResources = JSON.parse(read(`./search/${category}.json`).toString())
      const ids = summary.filter((m) => m.category === category).map((m) => m.id)
      expect(
        metas.map((m) => m.id),
        category,
      ).toEqual(ids)
      const stager = new Stager()
      metas.forEach((meta, i) => {
        const text = toIndexed(meta, resources.extras?.[meta.id], resources.styleWords)
        stager.add(text, i)
        stager.cjk(text, i)
      })
      const words = decodeWords(gunzipSync(files.get(`${category}.idx`)!))
      const cjk = decodeCjk(gunzipSync(files.get(`${category}.cjk`)!))
      const expected = stager.packWords()
      const expectedCjk = stager.packCjk()
      expect(words.keys, category).toBe(expected.keys)
      expect(words.docs, category).toBe(ids.length)
      expect(words.ids, category).toBe(idsFingerprint(ids))
      expect(words.styles, category).toEqual([...styleWords(metas, resources)])
      expect(cjk.docs, category).toBe(ids.length)
      // both files name their build (the CJK file may arrive from a later one)
      expect(words.build, category).toMatch(/^[0-9a-f]{16}$/)
      expect(cjk.build, category).toBe(words.build)
      for (const [actual, fresh] of [
        [words.lengths, expected.lengths],
        [words.offsets, expected.offsets],
        [words.postings, expected.postings],
        [cjk.keys, expectedCjk.keys],
        [cjk.offsets, expectedCjk.offsets],
        [cjk.postings, expectedCjk.postings],
      ] as const) {
        expect(Buffer.from(actual.buffer).equals(Buffer.from(fresh.buffer)), category).toBe(true)
      }
    }
  },
)

it('builds only the requested categories', () => {
  const files = buildSearchIndexFiles(src, { categories: ['card'] })
  expect([...files.keys()].sort()).toEqual(['card.cjk', 'card.idx', 'card.tags.json'])
})
