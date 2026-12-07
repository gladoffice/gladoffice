// SPDX-License-Identifier: Apache-2.0
// Template names outside the metadata (template-names.ts).
import { expect, it, vi } from 'vitest'
import type { TemplateCatalog } from '../host/catalog-types'
import { fetchNamesFor, trackCategories } from './template-names'

it("the editor's scoped copies of one host library fetch each names file once, and hold no copy", async () => {
  const loadNames = vi.fn(async () => ({ a: 'A' }))
  const host = { index: [], loadCategory: async () => [], loadNames } as unknown as TemplateCatalog
  fetchNamesFor('fr')
  // each My templates change makes a new scoped copy of the host's library
  for (let i = 0; i < 3; i++) trackCategories({ ...host } as TemplateCatalog, ['poster'])
  await Promise.resolve()
  expect(loadNames).toHaveBeenCalledTimes(1)
  expect(loadNames).toHaveBeenCalledWith('poster', 'fr')
  fetchNamesFor('de')
  expect(loadNames).toHaveBeenCalledTimes(2)
  fetchNamesFor('en')
})
