// SPDX-License-Identifier: Apache-2.0
/**
 * What the reader remembers (docs/spec/viewers.md, E-book): per book its position,
 * bookmarks, highlights and notes, keyed by the book's identifier, else a hash of its
 * bytes, at most 200 books with the oldest dropped first; and the appearance, for every
 * book. All in `localStorage['gladoffice.ebook.readerState']`; without storage nothing is kept.
 */
import { writeLocalPref } from '@gladoffice/platform/local-pref'

const STORAGE_KEY = 'gladoffice.ebook.readerState'
export const MAX_BOOKS = 200

export interface Bookmark {
  /** an EPUB CFI */
  cfi: string
  label: string
}

export interface Note {
  /** an EPUB CFI range */
  cfi: string
  /** the highlighted text */
  text: string
  note?: string
  color?: string
}

export interface BookState {
  /** the CFI of the place last read */
  position?: string
  /** how far through the book, 0–1 */
  fraction?: number
  bookmarks: Bookmark[]
  notes: Note[]
}

export type PageColors = 'auto' | 'light' | 'sepia' | 'night'

export interface Appearance {
  /** percent of the book's own size */
  fontSize: number
  lineHeight: number
  pages: PageColors
  flow: 'paginated' | 'scrolled'
}

interface Stored {
  books: Record<string, BookState & { opened: number }>
  appearance?: Appearance
}

const DEFAULT_APPEARANCE: Appearance = {
  fontSize: 100,
  lineHeight: 1.5,
  pages: 'auto',
  flow: 'paginated',
}

function read(): Stored {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Stored | null
    if (parsed && typeof parsed === 'object' && parsed.books && typeof parsed.books === 'object')
      return parsed
  } catch {
    // no storage, or not ours
  }
  return { books: {} }
}

/** with no storage, or full, the reader works without it */
const write = (stored: Stored) => writeLocalPref(STORAGE_KEY, JSON.stringify(stored))

/** the key a book's state is kept under: its identifier, else the SHA-256 of its bytes */
export async function bookKey(identifier: string | undefined, bytes: Uint8Array): Promise<string> {
  const id = identifier?.trim()
  if (id) return `id:${id}`
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice()))
  return `sha256:${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

export function loadBook(key: string): BookState {
  const state = read().books[key]
  return {
    ...(state?.position ? { position: state.position } : {}),
    ...(typeof state?.fraction === 'number' ? { fraction: state.fraction } : {}),
    bookmarks: Array.isArray(state?.bookmarks) ? state.bookmarks : [],
    notes: Array.isArray(state?.notes) ? state.notes : [],
  }
}

export function saveBook(key: string, state: BookState, now = Date.now()) {
  const stored = read()
  stored.books[key] = { ...state, opened: now }
  const keys = Object.keys(stored.books)
  if (keys.length > MAX_BOOKS)
    keys
      .sort((a, b) => stored.books[a]!.opened - stored.books[b]!.opened)
      .slice(0, keys.length - MAX_BOOKS)
      .forEach((old) => delete stored.books[old])
  write(stored)
}

export function loadAppearance(): Appearance {
  return { ...DEFAULT_APPEARANCE, ...read().appearance }
}

export function saveAppearance(appearance: Appearance) {
  write({ ...read(), appearance })
}
