// SPDX-License-Identifier: Apache-2.0
// Design thumbnails in Recent files (docs/spec/shell.md, Recent files): drawn here,
// once per version of a file, and kept in browser storage.
import { expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import { Thumbnails, type ThumbnailCache } from '../src/thumbnails'

const design = (id: string, lastModified = 1, size = 10): OfficeFile => ({
  id,
  name: `${id}.gladoffice`,
  bytes: new Uint8Array(size),
  mimeType: 'application/json',
  lastModified,
})

function memory(): { cache: ThumbnailCache; saved: () => Record<string, unknown> } {
  let value: Record<string, { stamp: string; url: string }> = {}
  return {
    cache: { load: async () => value, save: async (next) => void (value = structuredClone(next)) },
    saved: () => value,
  }
}

it('a cached thumbnail is reused until the file changes', async () => {
  const store = memory()
  const render = vi.fn(async (file: OfficeFile) => `data:image/jpeg;base64,${file.lastModified}`)
  const thumbnails = new Thumbnails(render, store.cache)
  expect(await thumbnails.get(design('poster'))).toBe('data:image/jpeg;base64,1')
  expect(await thumbnails.get(design('poster'))).toBe('data:image/jpeg;base64,1')
  expect(render).toHaveBeenCalledTimes(1)
  // a new start reads the stored picture instead of drawing again
  const again = new Thumbnails(render, store.cache)
  expect(await again.get(design('poster'))).toBe('data:image/jpeg;base64,1')
  expect(render).toHaveBeenCalledTimes(1)
  // a changed file is drawn again
  expect(await again.get(design('poster', 2))).toBe('data:image/jpeg;base64,2')
  expect(render).toHaveBeenCalledTimes(2)
})

it('only designs under the size limit are drawn, one at a time, and pruned with the list', async () => {
  const store = memory()
  let running = 0
  let most = 0
  const render = vi.fn(async (file: OfficeFile) => {
    most = Math.max(most, ++running)
    await new Promise((resolve) => setTimeout(resolve, 5))
    running -= 1
    return `url-${file.id}`
  })
  const thumbnails = new Thumbnails(render, store.cache, 100)
  const [a, b] = await Promise.all([thumbnails.get(design('a')), thumbnails.get(design('b'))])
  expect([a, b]).toEqual(['url-a', 'url-b'])
  expect(most).toBe(1)
  expect(await thumbnails.get(design('huge', 1, 101))).toBeUndefined()
  expect(await thumbnails.get({ ...design('doc'), name: 'doc.docx' })).toBeUndefined()
  // a design that cannot be drawn keeps the tile, and is not tried again
  render.mockRejectedValueOnce(new Error('broken'))
  expect(await thumbnails.get(design('broken'))).toBeUndefined()
  expect(await thumbnails.get(design('broken'))).toBeUndefined()
  expect(render).toHaveBeenCalledTimes(3)
  await thumbnails.prune(['b'])
  expect(Object.keys(store.saved())).toEqual(['b'])
})
