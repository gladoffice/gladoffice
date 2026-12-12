// SPDX-License-Identifier: Apache-2.0
/**
 * The library for the agent tools (docs/spec/music-library.md, Agent tools): the view's
 * search and filters, with names, descriptions and labels in the interface language, over
 * the main files and the shards'.
 */
import { withSearchTags, type LibraryPiece } from './catalog'
import { loadComposerNames } from './load-composers'
import { authorWords, filterPieces, resolveStyles, type Selection } from './facets'
import { MOOD_TAGS, canonicalMood } from './moods'
import type { LibraryFiles } from './files'
import { buildSearchIndex, searchPieces } from './search'
import { pieceTags } from './tags'
import { sortPieces, type LibrarySort } from './sort'
import { queryPositions } from '@gladoffice/platform/search-lexicon'
import { en, label, loadStrings, styleName, translate, type LibraryKey } from './strings'

export interface LibraryQuery {
  query?: string
  /** style ids, groups (`world`) or regions (`europe`) */
  style?: string[]
  /** `classical`: the Classical masterpieces; `video-score`: the Video scores */
  collection?: string[]
  /**
   * Author filter values: a composer id (`bach`), `other-classical`, a model of the catalogue's
   * authors (an effort is dropped), or the groups `human` and `ai`.
   */
  author?: string[]
  mood?: string[]
  use?: string[]
  /** tags (`src/tags.ts`): game scenes and genres, occasions, topics, feelings */
  tag?: string[]
  instrument?: string[]
  place?: string[]
  tempo?: string[]
  length?: string[]
  loop?: boolean
  sort?: LibrarySort
  limit?: number
}

export interface LibraryResult {
  id: string
  name: string
  description: string
  style: string
  styleName: string
  places: string[]
  moods: string[]
  uses: string[]
  /** tag ids */
  tags: string[]
  instruments: string[]
  loop: boolean
  bpm: number
  seconds: number
  key: string
  meter: string
  author: string
  /** `classical` or `video-score` for a piece of those collections */
  collection?: string
  popularity: number
}

export async function queryLibrary(
  files: LibraryFiles,
  lang: string,
  request: LibraryQuery,
): Promise<{ total: number; pieces: LibraryResult[] }> {
  const [plain, strings, search, composers, ...terms] = await Promise.all([
    files.catalog({ shards: true }),
    loadStrings(lang),
    files.search({ shards: true }),
    loadComposerNames(lang),
    ...[...new Set(['en', lang])].map((code) => files.terms(code)),
  ])
  const catalog = withSearchTags(plain, search)
  const names = await files.names(lang, catalog.nameLangs, { shards: true }).catch(() => null)
  const labels = (key: string) =>
    key in en ? [...new Set([en[key as LibraryKey], translate(strings, key as LibraryKey)])] : []
  const byId = new Map(catalog.pieces.map((piece) => [piece.id, piece]))
  const words = request.query?.trim() ?? ''
  // a word of any language, through the lexicon where the host provides one (libraries.md, 9)
  const positions = await queryPositions(words, lang)
  const searched: LibraryPiece[] = words
    ? searchPieces(
        buildSearchIndex(catalog, {
          labels,
          descriptions: search.descriptions,
          ...(names ? { names: names.pieces } : {}),
          composers,
          terms,
        }),
        words,
        positions,
      ).map((id) => byId.get(id)!)
    : catalog.pieces
  // an old mood word names its mood, or its tag (Moods)
  const lower = (values: readonly string[] = []) => values.map((value) => value.toLowerCase())
  const moods = lower(request.mood)
    .filter((word) => !MOOD_TAGS[word])
    .map((word) => canonicalMood(word) ?? word)
  const tags = [...lower(request.tag), ...lower(request.mood).flatMap((w) => MOOD_TAGS[w] ?? [])]
  const selection: Selection = {
    ...(request.style?.length ? { style: resolveStyles(catalog, request.style) } : {}),
    ...(request.collection ? { collection: request.collection } : {}),
    ...(request.author
      ? { author: request.author.flatMap((word) => authorWords(catalog, word)) }
      : {}),
    ...(moods.length ? { mood: moods } : {}),
    ...(request.use ? { use: request.use } : {}),
    ...(tags.length ? { tag: tags } : {}),
    ...(request.instrument ? { instrument: request.instrument } : {}),
    ...(request.place ? { place: request.place } : {}),
    ...(request.tempo ? { tempo: request.tempo } : {}),
    ...(request.length ? { length: request.length } : {}),
    ...(request.loop ? { loop: ['loop'] } : {}),
  }
  // a style filter that names nothing finds nothing, rather than everything
  if (request.style?.length && !selection.style?.length) return { total: 0, pieces: [] }
  const found = sortPieces(
    catalog,
    filterPieces(catalog, selection, searched),
    request.sort ?? 'default',
    lang,
    names?.pieces,
    composers,
  )
  const styles = new Map(catalog.styles.map((style) => [style.id, style]))
  return {
    total: found.length,
    pieces: found.slice(0, request.limit ?? 20).map((piece) => {
      const style = styles.get(piece.style)
      const own = names?.pieces[piece.id]
      return {
        id: piece.id,
        name: own?.[0] ?? piece.name,
        description: own?.[1] ?? search.descriptions[piece.id] ?? '',
        style: piece.style,
        styleName: style ? styleName(strings, style, catalog.styles) : piece.style,
        places: (style?.places ?? []).map((place) => label(strings, `place_${place}`, place)),
        moods: piece.moods,
        uses: piece.uses,
        tags: pieceTags(piece.style, piece.tags),
        instruments: piece.instruments,
        loop: piece.loop,
        bpm: piece.bpm,
        seconds: piece.seconds,
        key: piece.key,
        meter: piece.meter,
        author: catalog.authors[piece.author] ?? '',
        popularity: piece.popularity ?? 0,
        ...(piece.collection ? { collection: piece.collection } : {}),
      }
    }),
  }
}
