// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import {
  bookKey,
  loadBook,
  loadAppearance,
  saveAppearance,
  saveBook,
  MAX_BOOKS,
} from '../src/reader-state'

describe('reader state', () => {
  beforeEach(() => localStorage.clear())

  it('position, bookmarks and notes come back for the same book', async () => {
    const key = await bookKey('urn:uuid:1', new Uint8Array([1, 2, 3]))
    expect(key).toBe('id:urn:uuid:1')
    expect(loadBook(key)).toEqual({ bookmarks: [], notes: [] })
    saveBook(key, {
      position: 'epubcfi(/6/4!/4/2/1:0)',
      fraction: 0.25,
      bookmarks: [{ cfi: 'epubcfi(/6/4!/4/2/1:0)', label: 'Chapter One' }],
      notes: [
        { cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:5)', text: 'Hello', note: 'mine', color: 'yellow' },
      ],
    })
    // another book does not see them
    expect(loadBook(await bookKey(undefined, new Uint8Array([9])))).toEqual({
      bookmarks: [],
      notes: [],
    })
    const back = loadBook(key)
    expect(back.position).toBe('epubcfi(/6/4!/4/2/1:0)')
    expect(back.fraction).toBe(0.25)
    expect(back.bookmarks).toEqual([{ cfi: 'epubcfi(/6/4!/4/2/1:0)', label: 'Chapter One' }])
    expect(back.notes[0]).toMatchObject({ text: 'Hello', note: 'mine' })
    expect(JSON.parse(localStorage.getItem('gladoffice-ebook')!).books[key]).toBeDefined()
    // a book without an identifier is keyed by its bytes
    const a = await bookKey(undefined, new Uint8Array([1, 2, 3]))
    expect(a).toMatch(/^sha256:[0-9a-f]{64}$/)
    expect(await bookKey('  ', new Uint8Array([1, 2, 3]))).toBe(a)
  })

  it("the oldest book's notes are dropped past 200 books", () => {
    expect(MAX_BOOKS).toBe(200)
    let now = 1_000
    for (let i = 0; i <= MAX_BOOKS; i++)
      saveBook(`id:${i}`, { bookmarks: [], notes: [{ cfi: 'x', text: `book ${i}` }] }, now++)
    const books = JSON.parse(localStorage.getItem('gladoffice-ebook')!).books
    expect(Object.keys(books)).toHaveLength(MAX_BOOKS)
    expect(loadBook('id:0').notes).toEqual([])
    expect(loadBook('id:1').notes).toHaveLength(1)
    expect(loadBook(`id:${MAX_BOOKS}`).notes).toHaveLength(1)
  })

  it('appearance is remembered for every book', () => {
    expect(loadAppearance()).toEqual({
      fontSize: 100,
      lineHeight: 1.5,
      pages: 'auto',
      flow: 'paginated',
    })
    saveAppearance({ fontSize: 120, lineHeight: 1.8, pages: 'sepia', flow: 'scrolled' })
    expect(loadAppearance()).toEqual({
      fontSize: 120,
      lineHeight: 1.8,
      pages: 'sepia',
      flow: 'scrolled',
    })
  })

  it('works without storage', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('blocked')
      },
    })
    try {
      saveBook('id:x', { bookmarks: [], notes: [] })
      expect(loadBook('id:x')).toEqual({ bookmarks: [], notes: [] })
    } finally {
      Object.defineProperty(globalThis, 'localStorage', original)
    }
  })
})
