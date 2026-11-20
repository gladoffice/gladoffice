// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Where the music library's files are served (docs/spec/music-library.md, Served files):
 * from its own origin when the build sets `GLADOFFICE_MUSIC_URL` (an R2 bucket), else
 * beside the template files, in their `music/` folder (the template site, or a build's
 * own `templates/`). Dev servers and unit tests read the package's own `library/` (a
 * `/@fs/` URL under a dev server). The one place a build turns a library file into a URL.
 */
import type { LibraryCatalog, LibraryNames, LibrarySearchData, LibraryTerms } from './catalog'
import { pieceFile } from './catalog'

// a variable, not a literal: the bundler must not resolve the folder as assets
const PACKAGE_FILES = '../library/'

/** The folder of the library's files, with a trailing slash. */
export function musicLibraryBase(): string {
  const own: string | undefined = import.meta.env.GLADOFFICE_MUSIC_URL
  if (own) return new URL(own, globalThis.document?.baseURI).href
  const site: string | undefined = import.meta.env.GLADOFFICE_TEMPLATES_URL
  if (site) return new URL('music/', new URL(site, globalThis.document?.baseURI)).href
  return new URL(PACKAGE_FILES, import.meta.url).href
}

export function musicLibraryUrl(path: string): string {
  return new URL(path, musicLibraryBase()).href
}

export type Fetcher = (url: string) => Promise<Response>

/** What the library reads; tests and the agent tools may give their own fetch. */
export class LibraryFiles {
  private pending = new Map<string, Promise<unknown>>()
  constructor(private readonly fetcher: Fetcher = (url) => fetch(url)) {}

  /** a JSON file, fetched once; a failed fetch is tried again next time */
  private json<T>(path: string): Promise<T> {
    let request = this.pending.get(path) as Promise<T> | undefined
    if (!request) {
      request = this.fetcher(musicLibraryUrl(path)).then((response) => {
        if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
        return response.json() as Promise<T>
      })
      this.pending.set(path, request)
      request.catch(() => this.pending.delete(path))
    }
    return request
  }

  catalog(): Promise<LibraryCatalog> {
    return this.json('catalog.json')
  }
  search(): Promise<LibrarySearchData> {
    return this.json('search.json')
  }
  /** names and descriptions in `lang`, or null when the library has none in it */
  names(lang: string, langs: readonly string[]): Promise<LibraryNames | null> {
    return langs.includes(lang) ? this.json(`i18n/${lang}.json`) : Promise.resolve(null)
  }
  /** a language's search words and tag labels, or null when the library has none in it */
  terms(lang: string): Promise<LibraryTerms | null> {
    return this.json<LibraryTerms>(`terms/${lang}.json`).catch(() => null)
  }
  /** a piece's `.gladmusic` text (not cached here: the service worker keeps it) */
  async piece(id: string): Promise<string> {
    const response = await this.fetcher(musicLibraryUrl(pieceFile(encodeURIComponent(id))))
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`)
    return response.text()
  }
}
