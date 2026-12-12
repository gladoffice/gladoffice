// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Composer names (docs/spec/music-library.md, Composer names).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import MusicLibrary from '../src/MusicLibrary.svelte'
import { composerName, type ComposerTranslations } from '../src/composers'
import { LibraryFiles } from '../src/files'
import { loadComposerNames } from '../src/load-composers'
import { queryLibrary } from '../src/query'
import { buildSearchIndex, searchPieces } from '../src/search'
import { sortPieces } from '../src/sort'
import { composersJson, readRegistry, traditionalComposers } from '../scripts/composers'
import { AWAITING_TRANSLATORS } from './awaiting-translators'
import { FakePlayer } from './fake-player.svelte'
import { servedCatalog } from './served'

const root = join(import.meta.dirname, '..')
const library = join(root, 'library')
const files = () =>
  new LibraryFiles(
    async (url) =>
      new Response(readFileSync(join(library, decodeURIComponent(url.split('/library/')[1]!)))),
  )
const catalog = servedCatalog()
const registry = readRegistry()
const translations = (lang: string) =>
  JSON.parse(
    readFileSync(join(root, 'composers', 'i18n', `${lang}.json`), 'utf8'),
  ) as ComposerTranslations
/** languages whose script is not Latin: a name there never falls back to the Latin one */
const NON_LATIN = ['zh', 'zh-TW', 'ja', 'ko', 'ru', 'ar', 'he', 'hi', 'th']
const classicalAuthors = new Set(
  catalog.pieces.filter((p) => p.collection === 'classical').map((p) => catalog.authors[p.author]!),
)

afterEach(cleanup)

describe('composer names', () => {
  it('every classical composer has a name in every interface language', () => {
    const ids = registry.composers.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    // one registry entry per composer of a classical piece, and none unused
    expect(new Set(registry.composers.map((c) => c.name))).toEqual(classicalAuthors)
    for (const composer of registry.composers) {
      expect(composer.short.trim()).not.toBe('')
      for (const alias of composer.aliases ?? []) expect(classicalAuthors.has(alias)).toBe(false)
    }
    for (const lang of LANGS.filter((l) => l !== 'en')) {
      const file = join(root, 'composers', 'i18n', `${lang}.json`)
      expect(existsSync(file), lang).toBe(true)
      const { license, composers } = translations(lang)
      expect(license).toBe('SPDX-License-Identifier: Apache-2.0')
      const awaiting: readonly string[] = AWAITING_TRANSLATORS.composers
      expect(Object.keys(composers).sort(), lang).toEqual(
        ids.filter((id) => !awaiting.includes(id)).sort(),
      )
      for (const [id, names] of Object.entries(composers)) {
        expect(names, `${lang} ${id}`).toHaveLength(2)
        for (const name of names) {
          expect(name.trim(), `${lang} ${id}`).not.toBe('')
          if (NON_LATIN.includes(lang))
            expect(/[^\p{Script=Latin}\P{L}]/u.test(name), `${lang} ${id}: ${name}`).toBe(true)
        }
      }
    }
    // zh-TW is generated from zh, never translated
    expect(readFileSync(join(root, 'composers', 'i18n', 'zh-TW.json'), 'utf8')).toBe(
      composersJson(traditionalComposers(translations('zh'))),
    )
  })

  it('the library shows the composer in the interface language and short form where space is tight', async () => {
    const view = render(MusicLibrary, {
      props: {
        lang: 'ja',
        files: files(),
        player: new FakePlayer(),
        onOpen: vi.fn(),
        onClose: vi.fn(),
      },
    })
    // under a loaded machine the view's first render and each filter pass take seconds
    const slow = { timeout: 10_000 }
    await waitFor(() => expect(document.querySelector('.ml-rows')).toBeTruthy(), slow)
    const ja = translations('ja').composers.pachelbel!
    const search = document.querySelector<HTMLInputElement>('input[type=search]')!
    // Pachelbel wrote two pieces of the library (the Canon and a Magnificat fugue)
    const author = () => document.querySelector<HTMLElement>('.ml-rows > li .ml-col-author')!
    await fireEvent.input(search, { target: { value: 'Pachelbel' } })
    await waitFor(() => expect(document.querySelectorAll('.ml-rows > li')).toHaveLength(2), slow)
    // the names are a chunk of their own: under Vitest its import waits behind the view's
    // other modules (about 1.2 s), past waitFor's 1 s default
    await waitFor(
      () => expect(author().querySelector('[aria-hidden]')!.textContent).toBe(ja[1]),
      slow,
    )
    // the full name on hover and for screen readers
    expect(author().getAttribute('title')).toBe(ja[0])
    expect(author().querySelector('.ml-sr')!.textContent).toBe(ja[0])
    await view.rerender({ lang: 'en' })
    await waitFor(
      () => expect(author().querySelector('[aria-hidden]')!.textContent).toBe('Pachelbel'),
      slow,
    )
    expect(author().getAttribute('title')).toBe('Johann Pachelbel')
    // a model author stays as written, in every language
    const original = catalog.pieces.find((p) => !p.collection)!
    await view.rerender({ lang: 'ja' })
    await fireEvent.input(search, { target: { value: original.name } })
    await waitFor(
      () =>
        expect(
          [...document.querySelectorAll('.ml-rows > li .ml-col-author')].some(
            (cell) => cell.textContent === catalog.authors[original.author],
          ),
        ).toBe(true),
      slow,
    )
  })

  it("search finds a piece by its composer's localized name", async () => {
    const tchaikovsky = catalog.pieces
      .filter((p) => catalog.authors[p.author] === 'Pyotr Ilyich Tchaikovsky')
      .map((p) => p.id)
    expect(tchaikovsky.length).toBeGreaterThan(0)
    for (const lang of ['ru', 'ja', 'zh', 'ar']) {
      const [full, short] = translations(lang).composers.tchaikovsky!
      const index = buildSearchIndex(catalog, {
        labels: () => [],
        composers: await loadComposerNames(lang),
      })
      for (const query of [full, short, 'Tchaikovsky'])
        expect(searchPieces(index, query).sort(), `${lang} ${query}`).toEqual(
          [...tchaikovsky].sort(),
        )
    }
    // the old spelling still finds the composer of both Rimsky-Korsakov pieces
    const index = buildSearchIndex(catalog, {
      labels: () => [],
      composers: await loadComposerNames('en'),
    })
    expect(searchPieces(index, 'Nikolay Rimsky-Korsakov').sort()).toEqual([
      'classical-rimsky-capriccio',
      'classical-rimsky-scheherazade',
    ])
    // the agent tools search the same way
    const [, short] = translations('ko').composers.tchaikovsky!
    const found = await queryLibrary(files(), 'ko', { query: short, limit: 50 })
    expect(found.pieces.map((p) => p.id).sort()).toEqual([...tchaikovsky].sort())
  })

  it('sorting by composer collates the shown short name in the interface language', async () => {
    const order = new Map(catalog.pieces.map((p, i) => [p.id, i]))
    for (const lang of ['zh', 'ru', 'de']) {
      const names = await loadComposerNames(lang)
      const collator = new Intl.Collator(lang)
      const shown = (i: number, short: boolean) =>
        composerName(catalog.authors[i]!, names, { short })
      const expected = [...catalog.pieces].sort(
        (a, b) =>
          collator.compare(shown(a.author, true), shown(b.author, true)) ||
          collator.compare(shown(a.author, false), shown(b.author, false)) ||
          order.get(a.id)! - order.get(b.id)!,
      )
      const sorted = sortPieces(catalog, catalog.pieces, 'author', lang, null, names)
      expect(sorted.map((p) => p.id)).toEqual(expected.map((p) => p.id))
      // differs from the English order of canonical names
      const english = sortPieces(catalog, catalog.pieces, 'author', lang)
      expect(sorted.map((p) => p.id)).not.toEqual(english.map((p) => p.id))
    }
  })
})
