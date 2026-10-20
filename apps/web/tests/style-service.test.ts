// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import type { StyleEngine, StyleRecord } from '@gladoffice/artboard/style-service'
import type { ArtboardDocument } from '@gladoffice/artboard/model'
import { lazyStyleService, styleService } from '../src/style-service'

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

  it('there is no service until the engine is on next', () => {
    expect(styleService()).toBeUndefined()
  })
})
