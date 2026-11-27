// SPDX-License-Identifier: Apache-2.0
// The viewer's favourite styles, one list for the app and the style site
// (docs/spec/editors.md, Favourites shared with the style site; styles-site.md, Favourites).
import { describe, expect, it } from 'vitest'
import {
  STYLE_FAVOURITES_KEY,
  onStyleFavourites,
  readStyleFavourites,
  toggledFavourites,
  writeStyleFavourites,
} from '../src/style-favourites'

function memory(initial?: string) {
  const data = new Map<string, string>()
  if (initial !== undefined) data.set(STYLE_FAVOURITES_KEY, initial)
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}

describe('style favourites', () => {
  it('favourites are one list of style ids, newest first, without repeats', () => {
    expect(STYLE_FAVOURITES_KEY).toBe('gladoffice.styles.favourites')
    const store = memory()
    let list = toggledFavourites([], 'woodcut')
    list = toggledFavourites(list, 'memphis')
    expect(list).toEqual(['memphis', 'woodcut'])
    writeStyleFavourites(list, { store })
    expect(JSON.parse(store.data.get(STYLE_FAVOURITES_KEY)!)).toEqual(['memphis', 'woodcut'])
    expect(readStyleFavourites(store)).toEqual(['memphis', 'woodcut'])
    // a second toggle removes it
    expect(toggledFavourites(list, 'woodcut')).toEqual(['memphis'])
    // repeats and non-ids in the stored list are dropped
    expect(readStyleFavourites(memory('["a","a",3,"",null,"b"]'))).toEqual(['a', 'b'])
  })

  it('a broken or blocked storage reads as no favourites', () => {
    expect(readStyleFavourites(memory('{not json'))).toEqual([])
    expect(readStyleFavourites(memory('{"a":1}'))).toEqual([])
    expect(readStyleFavourites(undefined)).toEqual([])
    const throwing = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readStyleFavourites(throwing)).toEqual([])
    expect(() => writeStyleFavourites(['a'], { store: throwing })).not.toThrow()
  })

  it('a change in another tab or this page reaches every listener', () => {
    const target = new EventTarget()
    const store = memory()
    const seen: string[][] = []
    const stop = onStyleFavourites((ids) => seen.push(ids), { target, store })
    // this page: the writer tells every listener
    writeStyleFavourites(['woodcut'], { store, target })
    // another tab: the storage event, its own key only
    store.data.set(STYLE_FAVOURITES_KEY, '["memphis","woodcut"]')
    const storage = (key: string | null) =>
      Object.assign(new Event('storage'), { key, newValue: store.data.get(key ?? '') ?? null })
    target.dispatchEvent(storage(STYLE_FAVOURITES_KEY))
    target.dispatchEvent(storage('gladoffice.ui.theme'))
    // a cleared storage (key null) reads again
    store.data.clear()
    target.dispatchEvent(storage(null))
    expect(seen).toEqual([['woodcut'], ['memphis', 'woodcut'], []])
    stop()
    writeStyleFavourites(['x'], { store, target })
    expect(seen).toHaveLength(3)
  })
})
