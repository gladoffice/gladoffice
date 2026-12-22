// SPDX-License-Identifier: Apache-2.0
// Design thumbnails in Recent files (docs/spec/shell.md, Recent files): drawn here,
// once per version of a file, and kept in browser storage.
import { expect, it, vi } from 'vitest'
import type { RecentFile } from '@gladoffice/platform'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { zipSync } from 'fflate'
import { recentKind, tileKind } from '../src/file-kind'
import { Thumbnails, type ThumbnailCache } from '../src/thumbnails'

const design = (id: string, lastModified = 1, size = 10): RecentFile => ({
  id,
  name: `${id}.glad`,
  mimeType: 'application/json',
  lastModified,
  accessedAt: 1,
  size,
  head: new Uint8Array(),
})
const encode = (text: string) => new TextEncoder().encode(text)

/** a .glad package as another tool writes it: its kind only in `document.json`, or named first */
function glad(kind: string, named = false): Uint8Array {
  return zipSync({
    mimetype: [encode(GLAD_MIMETYPE), { level: 0 }],
    ...(named ? { kind: [encode(kind), { level: 0 }] as const } : {}),
    'document.json': encode(JSON.stringify({ kind, padding: 'x'.repeat(2000) })),
  } as Parameters<typeof zipSync>[0])
}

function memory(): { cache: ThumbnailCache; saved: () => Record<string, unknown> } {
  let value: Awaited<ReturnType<ThumbnailCache['load']>> = {}
  return {
    cache: { load: async () => value, save: async (next) => void (value = structuredClone(next)) },
    saved: () => value,
  }
}

it('a cached thumbnail is reused until the file changes', async () => {
  const store = memory()
  const read = vi.fn(async (id: string) => encode(id))
  let drawn = 0
  const render = async () => `url-${++drawn}`
  const thumbnails = new Thumbnails(read, render, store.cache)
  expect(await thumbnails.get(design('poster'))).toMatchObject({ url: 'url-1' })
  expect(await thumbnails.get(design('poster'))).toMatchObject({ url: 'url-1' })
  // a new start reads the stored picture instead of the file
  const again = new Thumbnails(read, render, store.cache)
  expect(await again.get(design('poster'))).toMatchObject({ url: 'url-1' })
  expect(read).toHaveBeenCalledTimes(1)
  // a changed file is drawn again
  expect(await again.get(design('poster', 2))).toMatchObject({ url: 'url-2' })
  expect(read).toHaveBeenCalledTimes(2)
})

it('only designs under the size limit are read and drawn, one at a time, and pruned with the list', async () => {
  const store = memory()
  let running = 0
  let most = 0
  const read = vi.fn(async (id: string) => {
    most = Math.max(most, ++running)
    return id === 'gone' ? undefined : encode(id)
  })
  const render = vi.fn(async (bytes: Uint8Array) => {
    await new Promise((resolve) => setTimeout(resolve, 5))
    running -= 1
    return `url-${new TextDecoder().decode(bytes)}`
  })
  const thumbnails = new Thumbnails(read, render, store.cache, 100)
  const [a, b] = await Promise.all([thumbnails.get(design('a')), thumbnails.get(design('b'))])
  expect([a, b]).toEqual([{ url: 'url-a' }, { url: 'url-b' }])
  expect(most).toBe(1)
  expect(await thumbnails.get(design('huge', 1, 101))).toEqual({})
  expect(await thumbnails.get({ ...design('doc'), name: 'doc.docx' })).toEqual({})
  expect(read).toHaveBeenCalledTimes(2)
  // a design that cannot be drawn keeps the tile, and is not tried again
  render.mockRejectedValueOnce(new Error('broken'))
  expect(await thumbnails.get(design('broken'))).toEqual({})
  expect(await thumbnails.get(design('broken'))).toEqual({})
  expect(render).toHaveBeenCalledTimes(3)
  // one removed meanwhile in another window is nothing to draw
  expect(await thumbnails.get(design('gone'))).toEqual({})
  await thumbnails.prune(['b'])
  expect(Object.keys(store.saved())).toEqual(['b'])
})

it('a recent design shows its kind from its first bytes, else once its document.json is read', async () => {
  const record = (id: string, bytes: Uint8Array): RecentFile => ({
    ...design(id, 1, bytes.length),
    head: bytes.slice(0, 512),
  })
  const tile = (file: RecentFile, read?: 'deck') => {
    const { kind, docKind } = recentKind(file, read)
    return tileKind(kind!, docKind)
  }
  expect(tile(record('named', glad('deck', true)))).toBe('slides')
  expect(tile(record('site', glad('site', true)))).toBe('web')

  const unnamed = record('unnamed', glad('deck'))
  expect(tile(unnamed)).toBe('design')
  const store = memory()
  const read = vi.fn(async () => glad('deck'))
  const render = vi.fn(async () => 'url')
  // over the size limit: read for its kind all the same, never drawn
  for (let start = 0; start < 2; start++) {
    const { kind, url } = await new Thumbnails(read, render, store.cache, 1).get(unnamed)
    expect(kind).toBe('deck')
    expect(tile(unnamed, 'deck')).toBe('slides')
    expect(url).toBeUndefined()
  }
  expect(read).toHaveBeenCalledTimes(1)
  expect(render).not.toHaveBeenCalled()
  // a thumbnail an older app stored says nothing of the kind: the file is read once more
  await store.cache.save({ unnamed: { stamp: `1:${unnamed.size}`, url: 'old' } })
  for (let start = 0; start < 2; start++)
    expect((await new Thumbnails(read, render, store.cache, 1).get(unnamed)).kind).toBe('deck')
  expect(read).toHaveBeenCalledTimes(2)
})
