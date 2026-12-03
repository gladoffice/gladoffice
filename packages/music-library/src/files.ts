// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
/**
 * Where the music library's files are served (docs/spec/music-library.md, Served files):
 * from its own origin when the build sets `GLADOFFICE_MUSIC_URL` (an R2 bucket), else
 * beside the template files, in their `music/` folder (the template site, or a build's
 * own `templates/`). Dev servers and unit tests read the package's own `library/` (a
 * `/@fs/` URL under a dev server). The one place a build turns a library file into a URL.
 */
import type {
  LibraryCatalog,
  LibraryLyrics,
  LibraryNames,
  SongLyrics,
  LibraryPiece,
  LibrarySearchData,
  LibraryTerms,
} from './catalog'
import { pieceFile, withShardSearch, withShards } from './catalog'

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
/** `shards`: the main files joined with the shards' (Served files, `video/`) */
export interface Scope {
  shards?: boolean
}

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

  /** the shards' own catalogues, those the main catalogue names */
  private shards(): Promise<{ path: string; catalog: LibraryCatalog }[]> {
    return this.catalog().then((main) =>
      Promise.all(
        (main.shards ?? []).map(async ({ path }) => ({
          path,
          catalog: await this.json<LibraryCatalog>(`${path}catalog.json`),
        })),
      ),
    )
  }

  /** `catalog.json`; with `shards`, joined with the shards' (Served files, Lookup by id) */
  catalog(scope: Scope = {}): Promise<LibraryCatalog> {
    if (!scope.shards) return this.json('catalog.json')
    return Promise.all([this.catalog(), this.shards()]).then(([main, shards]) =>
      withShards(
        main,
        shards.map((shard) => shard.catalog),
      ),
    )
  }
  search(scope: Scope = {}): Promise<LibrarySearchData> {
    const main = this.json<LibrarySearchData>('search.json')
    if (!scope.shards) return main
    return Promise.all([
      main,
      this.shards().then((shards) =>
        Promise.all(shards.map(({ path }) => this.json<LibrarySearchData>(`${path}search.json`))),
      ),
    ]).then(([data, shards]) => withShardSearch(data, shards))
  }
  /** names and descriptions in `lang`, or null when the library has none in it */
  async names(
    lang: string,
    langs: readonly string[],
    scope: Scope = {},
  ): Promise<LibraryNames | null> {
    const file = (path: string, has: readonly string[]) =>
      has.includes(lang) ? this.json<LibraryNames>(`${path}i18n/${lang}.json`) : null
    const main = await file('', scope.shards ? (await this.catalog()).nameLangs : langs)
    if (!scope.shards) return main
    const own = await Promise.all(
      (await this.shards()).map(({ path, catalog }) => file(path, catalog.nameLangs)),
    )
    const all = [main, ...own].filter((names) => names !== null)
    return all.length
      ? { license: all[0]!.license, pieces: Object.assign({}, ...all.map((n) => n.pieces)) }
      : null
  }
  /**
   * The one lookup of a piece id (Served files, Lookup by id): its entry and the catalogue
   * it is in, the main one first, the shards' only when the id is not there.
   */
  async find(id: string): Promise<{ catalog: LibraryCatalog; piece: LibraryPiece } | undefined> {
    const main = await this.catalog()
    const piece = main.pieces.find((entry) => entry.id === id)
    if (piece) return { catalog: main, piece }
    if (!main.shards?.length) return undefined
    const all = await this.catalog({ shards: true })
    const found = all.pieces.find((entry) => entry.id === id)
    return found && { catalog: all, piece: found }
  }
  /** a language's search words and tag labels, or null when the library has none in it */
  terms(lang: string): Promise<LibraryTerms | null> {
    return this.json<LibraryTerms>(`terms/${lang}.json`).catch(() => null)
  }
  /**
   * a song's words in `lang` (Lyrics), from its own folder's lyrics file, fetched only when
   * its catalogue entry lists `lang`; otherwise, or when the file fails, null
   */
  private async words(id: string, lang: string): Promise<SongLyrics | null> {
    const main = await this.catalog()
    let path = ''
    let piece = main.pieces.find((entry) => entry.id === id)
    for (const shard of piece ? [] : await this.shards()) {
      piece = shard.catalog.pieces.find((entry) => entry.id === id)
      if (piece) {
        path = shard.path
        break
      }
    }
    if (!piece?.lyrics?.includes(lang)) return null
    const file = await this.json<LibraryLyrics>(`${path}lyrics/${lang}.json`).catch(() => null)
    return file?.pieces[id] ?? null
  }
  /**
   * a piece's `.gladmusic` text (not cached here: the service worker keeps it); with `lang`,
   * that language's words in verse 1 when the library has them (Lyrics)
   */
  async piece(id: string, lang?: string): Promise<string> {
    const [response, words] = await Promise.all([
      this.fetcher(musicLibraryUrl(pieceFile(encodeURIComponent(id)))),
      lang ? this.words(id, lang).catch(() => null) : null,
    ])
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`)
    const text = await response.text()
    if (!words) return text
    const { withLyrics } = await import('./lyrics')
    return withLyrics(text, words)
  }
}
