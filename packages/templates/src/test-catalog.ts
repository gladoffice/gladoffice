// SPDX-License-Identifier: MIT
// Full catalogue for corpus tests only; never imported by runtime code.
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TemplateMeta, SearchResources } from '@gladoffice/artboard'
const here = dirname(fileURLToPath(import.meta.url))
const read = (file: string) => JSON.parse(readFileSync(join(here, file), 'utf8'))
export const TEST_INDEX = readdirSync(join(here, 'catalog')).flatMap((file) =>
  read(`./catalog/${file}`),
) as TemplateMeta[]
TEST_INDEX.sort((a, b) => (a.id < b.id ? -1 : 1))
export const TEST_SEARCH: SearchResources = { extras: {}, lexicon: {} }
for (const file of readdirSync(join(here, 'search'))) {
  const part = read(`./search/${file}`)
  Object.assign(TEST_SEARCH.extras!, part.extras)
  Object.assign(TEST_SEARCH.lexicon!, part.lexicon)
}
