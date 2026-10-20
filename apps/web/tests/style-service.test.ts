// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { DesignEngine, StyleEngine, StyleRecord } from '@gladoffice/artboard/style-service'
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import {
  lazyDesignService,
  lazyPickerService,
  lazyStyleService,
  stylePickerService,
  type PickerModule,
} from '../src/style-service'
import type { StyleBrowse } from '@gladoffice/artboard/style-picker'

const record = (id: string): StyleRecord & { name: string } => ({
  id,
  name: id,
  version: 1,
  items: {} as StyleRecord['items'],
})

describe('the visual-style service', () => {
  it('the design service loads the engine once, on first use', async () => {
    const doc = { pages: [] } as unknown as ArtboardDocument
    const engine: DesignEngine = {
      applyItems: vi.fn((d: ArtboardDocument) => ({ doc: d, refit: ['t'], reicon: [] })),
    }
    const load = vi
      .fn<() => Promise<DesignEngine>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(engine)
    const service = lazyDesignService(load)
    expect(load).not.toHaveBeenCalled()
    // a failed load is tried again on the next use
    await expect(service.apply(doc, { fonts: 'a' })).rejects.toThrow('offline')
    const applied = await service.apply(doc, { fonts: 'b' }, { pages: [0] })
    expect(engine.applyItems).toHaveBeenCalledWith(doc, { fonts: 'b' }, { pages: [0] })
    expect(applied.refit).toEqual(['t'])
    await service.apply(doc, { colour: 'c' })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it("the gallery's style service loads the engine once, on first use", async () => {
    const doc = { pages: [] } as unknown as ArtboardDocument
    const engine: StyleEngine<ReturnType<typeof record>> = {
      resolveStyle: vi.fn((id: string) => record(id)),
      applyStyle: vi.fn((d: ArtboardDocument) => ({ doc: d, refit: ['t'], reicon: [] })),
    }
    const load = vi
      .fn<() => Promise<typeof engine>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(engine)
    const service = lazyStyleService(load)
    expect(load).not.toHaveBeenCalled()
    // a failed load is tried again on the next use
    await expect(service.resolve('a')).rejects.toThrow('offline')
    const style = await service.resolve('a', { fonts: 'b' })
    expect(engine.resolveStyle).toHaveBeenCalledWith('a', { fonts: 'b' })
    const applied = await service.apply(doc, style, { pages: [0] })
    expect(engine.applyStyle).toHaveBeenCalledWith(doc, style, { pages: [0] })
    expect(applied.refit).toEqual(['t'])
    await service.resolve('c')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('the picker service loads the browse chunk once per locale and search on first use', async () => {
    const browsed: string[] = []
    const searched: string[] = []
    const picker: PickerModule = {
      browse: vi.fn(async (locale: string) => {
        browsed.push(locale)
        if (locale === 'xx') throw new Error('offline')
        return { listStyles: () => [] } as unknown as StyleBrowse
      }),
      searchDocs: vi.fn(async (locale: string) => {
        searched.push(locale)
        return [{ id: 'woodcut', terms: ['Woodcut'] }]
      }),
    }
    const load = vi.fn(async () => picker)
    const service = lazyPickerService(load, { pictureUrl: (name) => `/${name}.webp` })
    // nothing loads until the picker asks
    expect(load).not.toHaveBeenCalled()
    await Promise.all([service.browse('fr'), service.browse('fr')])
    await service.browse('fr')
    await service.browse('ja')
    expect(browsed).toEqual(['fr', 'ja'])
    expect(searched).toEqual([])
    expect(load).toHaveBeenCalledTimes(1)
    // the search chunk on the first search, once
    await service.searchDocs('fr')
    await service.searchDocs('fr')
    expect(searched).toEqual(['fr'])
    // a failed chunk is asked again
    await expect(service.browse('xx')).rejects.toThrow('offline')
    await expect(service.browse('xx')).rejects.toThrow('offline')
    expect(browsed.filter((l) => l === 'xx')).toHaveLength(2)
    expect(service.pictureUrl('woodcut--still')).toBe('/woodcut--still.webp')
  })

  it('every build has the picker service, its data loaded only when asked', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const service = await stylePickerService()
    expect(service.browse).toBeTypeOf('function')
    expect(service.pictureUrl('woodcut--still')).toMatch(/woodcut--still\.webp$/)
    expect(fetch).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
