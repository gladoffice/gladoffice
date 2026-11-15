// SPDX-License-Identifier: MIT
// Full catalogue for corpus tests only; never imported by runtime code.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TemplateMeta, SearchResources } from '@gladoffice/artboard/model'
const here = dirname(fileURLToPath(import.meta.url))
const read = (file: string) => JSON.parse(readFileSync(join(here, file), 'utf8'))
export const TEST_INDEX = readdirSync(join(here, 'catalog'))
  .filter((file) => /^[a-z-]+\.json$/.test(file))
  .flatMap((file) => read(`./catalog/${file}`)) as TemplateMeta[]
TEST_INDEX.sort((a, b) => (a.id < b.id ? -1 : 1))
// every lexicon shard, merged: the corpus tests search in all languages at once
export const TEST_SEARCH: SearchResources = { extras: {}, lexicon: {}, styleWords: {} }
for (const file of readdirSync(join(here, 'search'))) {
  if (file.startsWith('looks.') || file.startsWith('uses.')) continue
  if (!file.startsWith('lexicon.')) {
    const { extras, styleWords } = read(`./search/${file}`)
    Object.assign(TEST_SEARCH.extras!, extras)
    Object.assign(TEST_SEARCH.styleWords!, styleWords)
    continue
  }
  for (const [concept, terms] of Object.entries(
    read(`./search/${file}`) as Record<string, string[]>,
  ))
    TEST_SEARCH.lexicon![concept] = [...(TEST_SEARCH.lexicon![concept] ?? []), ...terms]
}
