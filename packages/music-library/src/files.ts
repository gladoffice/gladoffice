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
  LibraryNames,
  LibraryPiece,
  LibrarySearchData,
  LibraryTerms,
} from './catalog'
import {
  isListedShard,
  pieceFile,
  scoreFile,
  withListedShards,
  withShardSearch,
  withShards,
} from './catalog'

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

  /** the catalogues of the shards `catalog.json` names, the listed ones or the others */
  private shardCatalogs(listed: boolean): Promise<{ path: string; catalog: LibraryCatalog }[]> {
    return this.json<LibraryCatalog>('catalog.json').then((served) =>
      Promise.all(
        (served.shards ?? [])
          .filter((shard) => isListedShard(shard) === listed)
          .map(async ({ path }) => ({
            path,
            catalog: await this.json<LibraryCatalog>(`${path}catalog.json`),
          })),
      ),
    )
  }
  /** the shards listed under their own entry (Video scores), loaded only when needed */
  private shards() {
    return this.shardCatalogs(false)
  }
  /** the shards listed with the main pieces (Classical shard), loaded with the main catalogue */
  private listed() {
    return this.shardCatalogs(true)
  }

  /**
   * The main catalogue: `catalog.json` joined with its listed shards (Served files, Classical
   * shard); with `shards`, with the other shards' too (Lookup by id)
   */
  catalog(scope: Scope = {}): Promise<LibraryCatalog> {
    const main = Promise.all([this.json<LibraryCatalog>('catalog.json'), this.listed()]).then(
      ([served, listed]) =>
        withListedShards(
          served,
          listed.map((shard) => shard.catalog),
        ),
    )
    if (!scope.shards) return main
    return Promise.all([main, this.shards()]).then(([joined, shards]) =>
      withShards(
        joined,
        shards.map((shard) => shard.catalog),
      ),
    )
  }
  search(scope: Scope = {}): Promise<LibrarySearchData> {
    const shards = Promise.all([this.listed(), scope.shards ? this.shards() : []]).then((all) =>
      Promise.all(all.flat().map(({ path }) => this.json<LibrarySearchData>(`${path}search.json`))),
    )
    return Promise.all([this.json<LibrarySearchData>('search.json'), shards]).then(([data, own]) =>
      own.length ? withShardSearch(data, own) : data,
    )
  }
  /** names and descriptions in `lang`, or null when the library has none in it */
  async names(
    lang: string,
    langs: readonly string[],
    scope: Scope = {},
  ): Promise<LibraryNames | null> {
    const file = (path: string, has: readonly string[]) =>
      has.includes(lang) ? this.json<LibraryNames>(`${path}i18n/${lang}.json`) : null
    // `langs`: the languages the caller's catalogue has names in (the main one's when joined)
    if (!scope.shards && !langs.includes(lang)) return null
    const served = await this.json<LibraryCatalog>('catalog.json')
    const shards = [...(await this.listed()), ...(scope.shards ? await this.shards() : [])]
    const all = (
      await Promise.all([
        file('', served.nameLangs ?? langs),
        ...shards.map(({ path, catalog }) => file(path, catalog.nameLangs)),
      ])
    ).filter((names) => names !== null)
    return all.length
      ? { license: all[0]!.license, pieces: Object.assign({}, ...all.map((n) => n.pieces)) }
      : null
  }
  /** a piece's `.mxl` score from the MusicXML pack, for a piece the catalogue marks `score: 1` */
  async score(id: string): Promise<Uint8Array> {
    const response = await this.fetcher(musicLibraryUrl(scoreFile(encodeURIComponent(id))))
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`)
    return new Uint8Array(await response.arrayBuffer())
  }
  /**
   * A piece as MusicXML (`.mxl`; Download): the pack's verified source where the catalogue
   * marks `score: 1`, else the music editor's MusicXML export of the piece.
   */
  async musicXml(piece: Pick<LibraryPiece, 'id' | 'score'>, lang?: string): Promise<Uint8Array> {
    if (piece.score) return this.score(piece.id)
    const [text, { exportMusicXml, mxlFile, parseMusicFile }] = await Promise.all([
      this.piece(piece.id, lang),
      import('@gladoffice/music-core'),
    ])
    return mxlFile(exportMusicXml(parseMusicFile(text)).text)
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
   * a piece's `.gladmusic` text (not cached here: the service worker keeps it); with `lang`,
   * its lyric version in that language is the default when it has one (Lyrics)
   */
  async piece(id: string, lang?: string): Promise<string> {
    const response = await this.fetcher(musicLibraryUrl(pieceFile(encodeURIComponent(id))))
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`)
    const text = await response.text()
    // only a song with lyric versions loads the score reader here
    if (!lang || !text.includes('"lyrics"')) return text
    const { withLyricsIn } = await import('./lyrics')
    return await withLyricsIn(text, lang)
  }
}
