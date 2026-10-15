// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'
import { getCatalogSearch, loadCatalog } from './catalogSearch'
const meta: TemplateMeta = {
  id: 'a',
  name: 'Clean resume',
  category: 'resume',
  tags: [],
  width: 1,
  height: 1,
  palette: [],
}

describe('getCatalogSearch', () => {
  it('reports failed search data and retries next time', async () => {
    const loadSearchResources = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({})
    const library: TemplateLibrary = {
      index: [meta],
      loadCategory: async () => [meta],
      load: vi.fn(),
      loadSearchResources,
    }
    await expect(getCatalogSearch(library)).rejects.toThrow('offline')
    expect((await getCatalogSearch(library)).search('resume')).toEqual(['a'])
    expect(loadSearchResources).toHaveBeenCalledTimes(2)
  })

  it('loads category metadata and search data only in the requested scope', async () => {
    const loadCategory = vi.fn(async (_category: string) => [meta])
    const loadSearchResources = vi.fn(async () => ({}))
    const library: TemplateLibrary = {
      index: [meta, { ...meta, id: 'b', category: 'poster' }],
      loadCategory,
      loadSearchResources,
      load: vi.fn(),
    }
    expect(await loadCatalog(library, ['resume'])).toEqual([meta])
    expect(loadSearchResources).not.toHaveBeenCalled()
    expect((await getCatalogSearch(library, ['resume'])).search('clean')).toEqual(['a'])
    expect(loadCategory.mock.calls.every(([category]) => category === 'resume')).toBe(true)
    expect(loadSearchResources).toHaveBeenCalledExactlyOnceWith('resume')
  })
})
