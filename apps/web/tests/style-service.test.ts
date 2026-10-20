// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { StyleEngine, StyleRecord } from '@gladoffice/artboard/style-service'
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import {
  lazyPickerService,
  lazyStyleService,
  stylePickerService,
  styleService,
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
  it('the style service loads the engine once, on first use', async () => {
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

  it('the editors get the real engine through the style service', async () => {
    const service = styleService()
    const style = await service.resolve('woodcut')
    expect(style).toMatchObject({ id: 'woodcut', name: { en: expect.any(String) } })
    const doc = {
      id: 'd',
      kind: 'design',
      name: 'Doc',
      width: 1080,
      height: 1080,
      pages: [{ id: 'p', name: 'Page', background: '#ffffff', elements: [] }],
    } as unknown as ArtboardDocument
    const applied = await service.apply(doc, style)
    expect(applied.doc.style).toMatchObject({ id: 'woodcut', items: style.items })
    expect(applied.doc).not.toBe(doc)
    await expect(service.resolve('no-such-style')).rejects.toThrow('no-such-style')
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

  it('there is no picker service until the picker is on next', async () => {
    expect(await stylePickerService()).toBeUndefined()
  })
})
