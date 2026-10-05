import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.resetModules()
  vi.doUnmock('@artboard/templates')
})

describe('getCatalogSearch', () => {
  it('falls back to the basic index when the search data fails to load, and retries next time', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('chunk gone')).mockResolvedValue({})
    vi.doMock('@artboard/templates', async (orig) => ({
      ...(await orig<object>()),
      loadSearchResources: load,
    }))
    const { getCatalogSearch } = await import('./catalogSearch')
    const basic = await getCatalogSearch()
    expect(basic.search('resume').length).toBeGreaterThan(0)
    await getCatalogSearch()
    expect(load).toHaveBeenCalledTimes(2)
  })
})
