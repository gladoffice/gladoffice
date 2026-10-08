// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'
import { getCatalogSearch } from './catalogSearch'

const meta = (id: string, name: string): TemplateMeta => ({
  id,
  name,
  category: 'resume',
  tags: [],
  width: 1,
  height: 1,
  palette: ['#000'],
})

describe('getCatalogSearch', () => {
  it('falls back to the basic index when the search data fails to load, and retries next time', async () => {
    const loadSearchResources = vi
      .fn()
      .mockRejectedValueOnce(new Error('chunk gone'))
      .mockResolvedValue({ extras: {}, lexicon: {}, categoryTerms: {} })
    const library: TemplateLibrary = {
      index: [meta('a', 'Clean resume'), meta('b', 'Party poster')],
      load: vi.fn(),
      loadSearchResources,
    }
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const basic = await getCatalogSearch(library)
    expect(basic.search('resume')).toContain('a')
    await getCatalogSearch(library)
    expect(loadSearchResources).toHaveBeenCalledTimes(2)
  })

  it('answers from the basic index when the library has no search data', async () => {
    const library: TemplateLibrary = { index: [meta('a', 'Clean resume')], load: vi.fn() }
    expect((await getCatalogSearch(library)).search('clean')).toEqual(['a'])
  })
})
