// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The served files (docs/spec/music-library.md, Served files).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { composersText, parseMusicFile } from '@gladoffice/music-core'
import {
  LISTED_SHARDS,
  SHARD_PIECES,
  type LibraryCatalog,
  type LibrarySearchData,
} from '../src/catalog'
import { scoreIds } from '../scripts/library-files'
import { LIBRARY_BUDGETS, libraryBudget } from '../scripts/budgets.mjs'
import { LibraryFiles, musicLibraryUrl } from '../src/files'
import { filterPieces } from '../src/facets'
import { queryLibrary } from '../src/query'
import { sortPieces } from '../src/sort'
import { diskFiles, servedCatalog, servedSearch } from './served'

const root = join(import.meta.dirname, '..', 'library')
const at = (path: string) => join(root, path)
/** `catalog.json` as served, naming every shard */
const served = JSON.parse(readFileSync(at('catalog.json'), 'utf8')) as LibraryCatalog
/** the main catalogue as the view takes it, the listed shard joined in (Classical shard) */
const catalog = servedCatalog()
/** every shard's catalogue, each with its folder (Served files) */
const folders = (served.shards ?? []).map((shard) => ({
  path: shard.path,
  catalog: JSON.parse(readFileSync(at(`${shard.path}catalog.json`), 'utf8')) as LibraryCatalog,
}))
/** the shards listed under their own entry (`video/`) */
const shards = folders.filter(({ path }) => catalog.shards?.some((shard) => shard.path === path))

afterEach(() => vi.unstubAllEnvs())

describe('library files', () => {
  it('Default and agent searches without an explicit sort follow the category display order', async () => {
    const categories = [
      catalog.pieces.filter((piece) => piece.collection === 'classical'),
      ...['background', 'other', 'game', 'world'].map((group) => {
        const styles = catalog.styles.filter((style) => style.group === group)
        return catalog.pieces.filter(
          (piece) => !piece.collection && styles.some((style) => style.id === piece.style),
        )
      }),
    ]
    const expected = categories.flatMap((pieces) =>
      catalog.styles.flatMap((style) =>
        pieces
          .filter((piece) => piece.style === style.id)
          .sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id)),
      ),
    )
    expect(expected[0]!.style).toBe('classical:baroque')
    expect(catalog.pieces.map((piece) => piece.id)).toEqual(expected.map((piece) => piece.id))
    expect(filterPieces(catalog, {})).toEqual(expected)
    const files = new LibraryFiles(
      async (url) => new Response(readFileSync(at(url.split('/library/')[1]!))),
    )
    // the agent search covers the shards too, their pieces after the main library's
    const all = [...expected, ...shards.flatMap((shard) => shard.catalog.pieces)]
    const found = await queryLibrary(files, 'en', { limit: all.length })
    expect(found.total).toBe(all.length)
    expect(found.pieces.map((piece) => piece.id)).toEqual(all.map((piece) => piece.id))
    expect(found.pieces[0]!.styleName).toBe('Baroque (c. 1600–1750)')
    // the agent search's author takes composer ids, other-classical and the groups human and ai
    for (const author of ['human', 'other-classical', 'pachelbel']) {
      const human = await queryLibrary(files, 'en', { author: [author], query: 'Pachelbel' })
      expect(human.pieces.map((piece) => piece.id)).toEqual([
        'classical-pachelbel-canon',
        'classical-pachelbel-magnificat-primi-toni-11',
      ])
    }
    const bach = await queryLibrary(files, 'en', { author: ['bach'], limit: all.length })
    expect(bach.total).toBeGreaterThanOrEqual(20)
    expect(new Set(bach.pieces.map((piece) => piece.author))).toEqual(
      new Set(['Johann Sebastian Bach']),
    )
    const ai = await queryLibrary(files, 'en', { author: ['ai'], limit: all.length })
    expect(ai.pieces.some((piece) => piece.collection === 'classical')).toBe(false)
    expect(ai.total + (await queryLibrary(files, 'en', { author: ['human'] })).total).toBe(
      all.length,
    )
    // an agent search by an author with or without its effort finds every effort's pieces
    const authorOf = new Map([
      ...expected.map((piece) => [piece.id, catalog.authors[piece.author]!] as const),
      ...shards.flatMap((shard) =>
        shard.catalog.pieces.map(
          (piece) => [piece.id, shard.catalog.authors[piece.author]!] as const,
        ),
      ),
    ])
    const opus = [...authorOf].filter(([, author]) => author.startsWith('Claude Opus 5.5 '))
    expect(new Set(opus.map(([, author]) => author)).size).toBeGreaterThan(1)
    for (const author of ['Claude Opus 5.5', 'Claude Opus 5.5 xhigh']) {
      const byModel = await queryLibrary(files, 'en', { author: [author], limit: all.length })
      expect(byModel.pieces.map((piece) => [piece.id, piece.author]).sort()).toEqual(opus.sort())
    }
    const filtered = await queryLibrary(files, 'en', { style: ['other'], limit: all.length })
    expect(filtered.pieces.map((piece) => piece.id)).toEqual(
      all
        .filter(
          (piece) => catalog.styles.find((style) => style.id === piece.style)!.group === 'other',
        )
        .map((piece) => piece.id),
    )
  })

  it('the best-known classical pieces lead the popularity sort however large the library grows', () => {
    const top = sortPieces(catalog, catalog.pieces, 'popularity', 'en')
      .slice(0, 30)
      .map((piece) => piece.id)
    for (const id of [
      'classical-beethoven-fur-elise',
      'classical-bach-air',
      'classical-debussy-clair-de-lune',
    ])
      expect(top, id).toContain(id)
  })

  it('every classical piece has a reviewed popularity score and originals have zero popularity', async () => {
    const folder = join(root, '..', 'classical')
    const metas = readdirSync(folder)
      .filter(
        (file) =>
          file.endsWith('.json') && !file.endsWith('.repairs.json') && file !== 'scores.json',
      )
      .map((file) => JSON.parse(readFileSync(join(folder, file), 'utf8')))
    expect(metas).toHaveLength(catalog.pieces.filter((p) => p.collection === 'classical').length)
    const report = readFileSync(join(root, '..', 'reports', 'popularity.md'), 'utf8')
    const scores = new Map(metas.map((meta) => [meta.id, meta.popularity]))
    const reviewed = report
      .split('\n')
      .filter((line) => line.startsWith('| classical-'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((field) => field.trim()),
      )
    for (const piece of catalog.pieces) {
      if (piece.collection === 'classical') {
        expect(Number.isInteger(scores.get(piece.id)), piece.id).toBe(true)
        expect(piece.popularity, piece.id).toBe(scores.get(piece.id))
        expect(piece.popularity!).toBeGreaterThanOrEqual(0)
        expect(piece.popularity!).toBeLessThanOrEqual(100)
        const row = reviewed.find(([id]) => id === piece.id)!
        expect(row.slice(0, 3)).toEqual([piece.id, piece.name, String(piece.popularity)])
        expect(row[3]!.length).toBeGreaterThan(20)
      } else expect(piece.popularity ?? 0, piece.id).toBe(0)
    }
    expect(new Set(scores.values()).size).toBeGreaterThan(50)
    expect(Math.min(...scores.values())).toBeLessThan(25)
    expect(reviewed).toHaveLength(metas.length)
    const ranked = reviewed.map((line) => Number(line[2]))
    expect(ranked).toEqual([...ranked].sort((a, b) => b - a))
    const files = new LibraryFiles(
      async (url) => new Response(readFileSync(at(url.split('/library/')[1]!))),
    )
    const found = await queryLibrary(files, 'en', { sort: 'popularity', limit: 15 })
    expect(found.pieces[0]!.id).toBe('classical-beethoven-fur-elise')
    expect(found.pieces[0]!.popularity).toBe(100)
    expect(found.pieces.map((piece) => piece.popularity)).toEqual(ranked.slice(0, 15))
  })

  it('library scores carry the full CC0 dedication and the code is Apache-2.0', () => {
    const license = readFileSync(at('LICENSE-CONTENT'), 'utf8')
    expect(license).toContain('library/pieces/*.gladmusic')
    expect(license).toContain('original library pieces and classical score files')
    expect(license).toContain('CC0 1.0 Universal')
    expect(license).toContain('3. Public License Fallback.')
    expect(license).toContain('4. Limitations and Disclaimers.')
    const pkg = JSON.parse(readFileSync(join(root, '..', 'package.json'), 'utf8'))
    expect(pkg.license).toBe('Apache-2.0')
    // the classical metadata is CC0-1.0 like the scores (owner decision, 2026-11-28)
    const classical = join(root, '..', 'classical')
    for (const name of readdirSync(classical).filter((n) => n.endsWith('.json'))) {
      const { license } = JSON.parse(readFileSync(join(classical, name), 'utf8'))
      // the Canon's hand-written repair log carries no label
      if (name !== 'classical-pachelbel-canon.repairs.json')
        expect(license, name).toBe('SPDX-License-Identifier: CC0-1.0')
    }
    expect(catalog.pieces.some((piece) => piece.collection === 'classical')).toBe(true)
    expect(catalog.pieces.some((piece) => piece.collection !== 'classical')).toBe(true)
  })

  it('the catalogue lists every piece file and nothing else', () => {
    const files = readdirSync(at('pieces')).sort()
    const all = [catalog, ...shards.map((shard) => shard.catalog)]
    const pieces = all.flatMap((c) => c.pieces)
    expect(files).toEqual(pieces.map((piece) => `${piece.id}.gladmusic`).sort())
    expect(new Set(pieces.map((piece) => piece.id)).size).toBe(pieces.length)
    // names are unique across the main library and its shards
    expect(new Set(pieces.map((piece) => piece.name.toLowerCase())).size).toBe(pieces.length)
    const styles = new Set(catalog.styles.map((style) => style.id))
    for (const c of all)
      for (const piece of c.pieces.filter((_, i) => i % 50 === 0)) {
        const path = at(`pieces/${piece.id}.gladmusic`)
        expect(statSync(path).size).toBe(piece.bytes)
        const doc = parseMusicFile(readFileSync(path))
        expect({ title: doc.meta.title, composer: composersText(doc.meta) }).toEqual({
          title: piece.name,
          composer: c.authors[piece.author],
        })
        expect(styles.has(piece.style)).toBe(true)
      }
    for (const lang of catalog.nameLangs)
      expect(existsSync(at(`i18n/${lang}.json`)), lang).toBe(true)
    for (const { path, catalog: shard } of shards) {
      expect(shard.pieces.every((piece) => piece.collection === 'video-score')).toBe(true)
      for (const lang of shard.nameLangs)
        expect(existsSync(at(`${path}i18n/${lang}.json`)), lang).toBe(true)
    }
    expect(catalog.pieces.some((piece) => piece.collection === 'video-score')).toBe(false)
  })

  it('the classical pieces are served from their own shard and listed first as before', async () => {
    const parts = folders.filter(({ catalog: c }) => c.pieces[0]?.collection === 'classical')
    const own = { pieces: parts.flatMap(({ catalog: c }) => c.pieces) }
    expect(own.pieces.length).toBeGreaterThan(200)
    expect(own.pieces.every((piece) => piece.collection === 'classical')).toBe(true)
    for (const { path, catalog: part } of parts) {
      expect(part.styles).toEqual([])
      for (const lang of part.nameLangs)
        expect(existsSync(at(`${path}i18n/${lang}.json`)), lang).toBe(true)
    }
    expect(served.pieces.some((piece) => piece.collection === 'classical')).toBe(false)
    expect(served.styles.some((style) => style.id === 'classical:baroque')).toBe(true)
    // the view's main catalogue: the shard loads with it, its pieces first, and names no
    // shard but the one under its own entry
    const fetched: string[] = []
    const files = new LibraryFiles(async (url) => {
      const path = url.split('/library/')[1]!
      fetched.push(path)
      return new Response(readFileSync(at(path)))
    })
    const main = await files.catalog()
    expect(fetched.sort()).toEqual(
      ['catalog.json', ...parts.map(({ path }) => `${path}catalog.json`)].sort(),
    )
    expect(main.pieces.slice(0, own.pieces.length).map((piece) => piece.id)).toEqual(
      own.pieces.map((piece) => piece.id),
    )
    expect(main.pieces).toHaveLength(served.pieces.length + own.pieces.length)
    expect(main.shards?.map((shard) => shard.collection)).toEqual(['video-score'])
    const name = (id: string) => main.authors[main.pieces.find((p) => p.id === id)!.author]
    expect(name('classical-pachelbel-canon')).toBe('Johann Pachelbel')
    expect((await files.find('classical-pachelbel-canon'))?.piece.id).toBe(
      'classical-pachelbel-canon',
    )
    expect(fetched.some((path) => path.startsWith('video/'))).toBe(false)
    const names = await files.names('fr', main.nameLangs)
    expect(names?.pieces['classical-pachelbel-canon']?.[0]).toBeTruthy()
  })

  it('the classical pieces fill their shards in turn, SHARD_PIECES each', async () => {
    const refs = served.shards!.filter((shard) => shard.collection === 'classical')
    // numbered folders in order, each named for what it holds, each full but the last
    expect(refs.length).toBeGreaterThan(1)
    refs.forEach((ref, i) => {
      expect(ref.path).toMatch(new RegExp(`^${LISTED_SHARDS.classical}-${i + 1}-[0-9a-f]{8}/$`))
      const part = folders.find(({ path }) => path === ref.path)!.catalog
      expect(part.pieces).toHaveLength(ref.pieces)
      if (i < refs.length - 1) expect(ref.pieces).toBe(SHARD_PIECES)
      else expect(ref.pieces).toBeLessThanOrEqual(SHARD_PIECES)
    })
    // every reader finds, searches and opens a piece of each folder
    const files = diskFiles()
    const search = await files.search()
    for (const ref of refs) {
      const { id } = folders.find(({ path }) => path === ref.path)!.catalog.pieces.at(-1)!
      expect((await files.find(id))?.piece.id).toBe(id)
      // a piece reviewed without a description (it shows its name only) is indexed with ''
      expect(search.descriptions[id], id).toBeTypeOf('string')
      expect(parseMusicFile(await files.piece(id)).tracks.length, id).toBeGreaterThan(0)
    }
  })

  it('a new generation of the classical shards never reads an older one cached beside it', async () => {
    // the service worker refreshes each file on its own, so the unsplit shard an older main
    // catalogue named may still be cached; this one's folders have other names
    const classical = catalog.pieces.filter((piece) => piece.collection === 'classical')
    const older = new Map<string, unknown>(
      ['catalog.json', 'search.json', 'i18n/fr.json'].map((file) => [
        `classical/${file}`,
        { ...served, pieces: classical, descriptions: {}, license: '' },
      ]),
    )
    const fetched: string[] = []
    const files = new LibraryFiles(async (url) => {
      const path = url.split('/library/')[1]!
      fetched.push(path)
      return new Response(
        older.has(path) ? JSON.stringify(older.get(path)) : readFileSync(at(path)),
      )
    })
    const ids = (await files.catalog()).pieces.map((piece) => piece.id)
    expect(ids).toEqual(catalog.pieces.map((piece) => piece.id))
    expect(await files.search()).toEqual(servedSearch())
    expect((await files.names('fr', catalog.nameLangs))?.pieces[classical[0]!.id]).toBeTruthy()
    expect(fetched.filter((path) => older.has(path))).toEqual([])
  })

  it("a piece's MusicXML score is read from the library's scores folder", async () => {
    const asked: string[] = []
    const files = new LibraryFiles(async (url) => {
      asked.push(url)
      return url.endsWith('/scores/classical-bach-air.mxl')
        ? new Response(new Uint8Array([80, 75]))
        : new Response('', { status: 404 })
    })
    expect([...(await files.score('classical-bach-air'))]).toEqual([80, 75])
    expect(asked).toEqual([musicLibraryUrl('scores/classical-bach-air.mxl')])
    await expect(files.score('classical-none')).rejects.toThrow('classical-none: HTTP 404')
  })

  it('every piece marked with a score has its source score in a published pack', () => {
    const marked = catalog.pieces.filter((piece) => piece.score === 1).map((piece) => piece.id)
    expect(marked.length).toBeGreaterThan(1900)
    const { files } = JSON.parse(readFileSync(at('../../../packs.json'), 'utf8'))
    const { scores } = JSON.parse(readFileSync(at('../classical/scores.json'), 'utf8'))
    for (const id of marked) {
      expect(files[`packages/music-library/library/scores/${id}.mxl`], id).toBeDefined()
      expect(scores[id]?.route, id).toBe('source')
    }
    expect(marked.sort()).toEqual([...scoreIds()].sort())
  })

  it('every bell in the library is in tune', () => {
    const off: string[] = []
    let bells = 0
    for (const file of readdirSync(at('pieces'))) {
      const text = readFileSync(at(`pieces/${file}`), 'utf8')
      if (!text.includes('"bell"')) continue
      for (const { instrument } of parseMusicFile(text).tracks) {
        if (instrument.preset !== 'bell') continue
        bells++
        if ((instrument.params?.ratio ?? 3.5) !== 3.5) off.push(file)
      }
    }
    expect(bells).toBeGreaterThan(200)
    expect(off).toEqual([])
  })

  it('library files stay within their Brotli budgets', () => {
    const files = [
      'catalog.json',
      'search.json',
      ...catalog.nameLangs.map((l) => `i18n/${l}.json`),
      'terms/en.json',
      'terms/zh.json',
      ...folders.flatMap(({ path, catalog: shard }) => [
        `${path}catalog.json`,
        `${path}search.json`,
        ...shard.nameLangs.map((l) => `${path}i18n/${l}.json`),
      ]),
    ]
    for (const path of files) {
      const size = brotliCompressSync(readFileSync(at(path)), {
        params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
      }).length
      expect(size, path).toBeLessThan(libraryBudget(path)!)
    }
    expect(libraryBudget('catalog.json')).toBe(LIBRARY_BUDGETS.catalog)
    expect(libraryBudget('i18n/zh-TW.json')).toBe(LIBRARY_BUDGETS.names)
    expect(libraryBudget('terms/zh-TW.json')).toBe(LIBRARY_BUDGETS.terms)
    expect(libraryBudget('pieces/lofi-01.gladmusic')).toBeUndefined()
    // quality 11 on eight files takes a while on a busy machine
  }, 300_000)

  it('the catalogue leaves the tags to search.json, and the agent search reads them from there', async () => {
    const read = (path: string) => JSON.parse(readFileSync(at(path), 'utf8')) as LibrarySearchData
    const all = [catalog, ...shards.map((shard) => shard.catalog)]
    const pieces = all.flatMap((c) => c.pieces)
    for (const piece of pieces) expect(piece.tags, piece.id).toBeUndefined()
    const ids = new Set(pieces.map((piece) => piece.id))
    // the main search data and the shards': the agent search reads both
    const tagged = ['', ...folders.map((shard) => shard.path)].flatMap((path) =>
      Object.entries(read(`${path}search.json`).tags ?? {}),
    )
    expect(tagged.length).toBeGreaterThan(pieces.length / 2)
    for (const [id, tags] of tagged) {
      expect(ids.has(id), id).toBe(true)
      expect(tags.length, id).toBeGreaterThan(0)
    }
    const files = new LibraryFiles(
      async (url) => new Response(readFileSync(at(url.split('/library/')[1]!))),
    )
    // a tag only search.json gives (no style carries `wedding`)
    const found = await queryLibrary(files, 'en', { tag: ['wedding'], limit: 2000 })
    expect(found.total).toBe(tagged.filter(([, tags]) => tags.includes('wedding')).length)
    expect(found.total).toBeGreaterThan(0)
    for (const piece of found.pieces) expect(piece.tags).toContain('wedding')
  })

  it('a description that states a tempo states the catalogue BPM', () => {
    const read = (path: string) => JSON.parse(readFileSync(at(path), 'utf8')) as LibrarySearchData
    const parts = [{ path: '', catalog: served }, ...folders]
    const stated = new Map<string, number>()
    for (const { path, catalog: part } of parts) {
      const { descriptions } = read(`${path}search.json`)
      for (const piece of part.pieces)
        for (const [, bpm] of (descriptions[piece.id] ?? '').matchAll(
          /(\d+) (?:BPM|beats per minute)/g,
        )) {
          expect(Number(bpm), piece.id).toBe(piece.bpm)
          stated.set(piece.id, piece.bpm)
        }
    }
    // the video scores state theirs in every description
    expect(stated.size).toBeGreaterThanOrEqual(200)
  })

  it('library URLs follow the template files in a build and the package otherwise', async () => {
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'https://tmpl0.gladoffice.com/')
    expect(musicLibraryUrl('catalog.json')).toBe('https://tmpl0.gladoffice.com/music/catalog.json')
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', 'templates/')
    expect(musicLibraryUrl('pieces/a.gladmusic')).toBe(
      new URL('templates/music/pieces/a.gladmusic', document.baseURI).href,
    )
    vi.stubEnv('GLADOFFICE_TEMPLATES_URL', '')
    expect(musicLibraryUrl('catalog.json')).toMatch(
      /\/packages\/music-library\/library\/catalog\.json$/,
    )
    // a build with GLADOFFICE_MUSIC_URL: the library's own origin (an R2 bucket), at its root
    vi.stubEnv('GLADOFFICE_MUSIC_URL', 'https://music0.gladoffice.com/')
    for (const site of ['https://tmpl0.gladoffice.com/', 'templates/', '']) {
      vi.stubEnv('GLADOFFICE_TEMPLATES_URL', site)
      expect(musicLibraryUrl('pieces/a.gladmusic')).toBe(
        'https://music0.gladoffice.com/pieces/a.gladmusic',
      )
    }
    vi.stubEnv('GLADOFFICE_MUSIC_URL', '')
    // a failed fetch is tried again; a good one is kept
    let calls = 0
    const files = new LibraryFiles(async (url) => {
      calls++
      if (calls === 1) return new Response('', { status: 503 })
      expect(url).toMatch(/catalog\.json$/)
      return new Response('{"pieces":[]}')
    })
    await expect(files.catalog()).rejects.toThrow(/503/)
    expect(await files.catalog()).toEqual({ pieces: [] })
    await files.catalog()
    expect(calls).toBe(2)
    expect(await files.names('de', ['fr'])).toBeNull()
  })
})
