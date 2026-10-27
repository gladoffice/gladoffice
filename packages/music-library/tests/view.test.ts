// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The library view (docs/spec/music-library.md, Library view).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseMusicFile } from '@gladoffice/music-core'
import MusicLibrary from '../src/MusicLibrary.svelte'
import type { LibraryCatalog } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { sortPieces } from '../src/sort'
import { FakePlayer } from './fake-player.svelte'

/** the package's own files, as the view would fetch them */
const root = join(import.meta.dirname, '..', 'library')
const files = () =>
  new LibraryFiles(
    async (url) =>
      new Response(readFileSync(join(root, decodeURIComponent(url.split('/library/')[1]!)))),
  )
const catalog = JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8')) as LibraryCatalog
const total = catalog.pieces.length.toLocaleString('en')
const popular = sortPieces(catalog, catalog.pieces, 'popularity', 'en')

afterEach(cleanup)

async function mount(onOpen = vi.fn()) {
  const player = new FakePlayer()
  const view = render(MusicLibrary, {
    props: { lang: 'en', files: files(), player, onOpen, onClose: vi.fn() },
  })
  await waitFor(() => expect(view.container.ownerDocument.querySelector('.ml-rows')).toBeTruthy())
  return { ...view, player, onOpen }
}
const rows = () => [...document.querySelectorAll<HTMLElement>('.ml-rows > li')]
const count = () => document.querySelector('.ml-count')!.textContent
const button = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    typeof name === 'string'
      ? b.textContent?.trim().startsWith(name)
      : name.test(b.textContent ?? ''),
  )!

async function chooseSort(name: string) {
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-facet-button="sort"]')!)
  const option = [...document.querySelectorAll<HTMLButtonElement>('.ml-popover button')].find(
    (b) => b.textContent?.trim() === name,
  )!
  await fireEvent.click(option)
}

describe('library view', () => {
  it('searching a famous classical name opens a score with that name first', async () => {
    const { onOpen } = await mount()
    const name = 'Air on the G String — Orchestral Suite No. 3, BWV 1068, II'
    await fireEvent.click(button('Classical masterpieces'))
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: 'Air on the G String' },
    })
    await waitFor(() => expect(rows()).toHaveLength(1))
    await waitFor(() => expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toBe(name))
    await fireEvent.click(rows()[0]!.querySelector<HTMLButtonElement>('.ml-open')!)
    await waitFor(() => expect(onOpen).toHaveBeenCalledOnce())
    const opened = onOpen.mock.calls[0]![0]
    expect(opened.name).toBe(name)
    expect(parseMusicFile(opened.text).meta.title).toBe(name)
  })

  it('All music starts by popularity and Default restores category order', async () => {
    await mount()
    expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toBe('Für Elise, WoO 59')
    await chooseSort('Default')
    await fireEvent.click(button('Classical masterpieces'))
    await waitFor(() => expect(rows().length).toBe(60))
    await fireEvent.click(button('All music'))
    await waitFor(() => expect(rows().length).toBe(60))
    expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toBe(catalog.pieces[0]!.name)
    const background = catalog.pieces.find((piece) => !piece.collection)!
    for (let i = 0; i < 3; i++) await fireEvent.click(button('Show more'))
    const position = catalog.pieces.findIndex((piece) => piece.id === background.id)
    expect(rows()[position]!.querySelector('.ml-name-text')!.textContent).toBe(background.name)
    expect(rows()[position]!.querySelector('.ml-col-style')!.textContent).toBe('Ambient')
  })

  it('the sort control reorders filtered search results and keeps its choice across categories', async () => {
    await mount()
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: 'Chopin' },
    })
    await fireEvent.click(button('Classical masterpieces'))
    const pieces = catalog.pieces.filter((p) => catalog.authors[p.author] === 'Frédéric Chopin')
    for (const [name, sort] of [
      ['Length', 'length'],
      ['Tempo', 'tempo'],
      ['Name', 'name'],
      ['Composer / author', 'author'],
      ['Popularity', 'popularity'],
    ] as const) {
      await chooseSort(name)
      const expected = sortPieces(catalog, pieces, sort, 'en')
      await waitFor(() =>
        expect(rows().map((r) => r.querySelector('.ml-name-text')!.textContent)).toEqual(
          expected.map((p) => p.name),
        ),
      )
    }
    await chooseSort('Tempo')
    await fireEvent.input(document.querySelector('input[type=search]')!, { target: { value: '' } })
    await fireEvent.click(button('Genres'))
    expect(document.querySelector('[data-facet-button="sort"]')!.textContent).toContain('Tempo')
    const originalStyles = new Set(
      catalog.styles.filter((s) => s.group === 'other').map((s) => s.id),
    )
    const expected = sortPieces(
      catalog,
      catalog.pieces.filter((p) => originalStyles.has(p.style)),
      'tempo',
      'en',
    )
    await waitFor(() =>
      expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toBe(expected[0]!.name),
    )
  })

  it('Name sorting updates when the displayed language changes', async () => {
    const view = await mount()
    await fireEvent.click(button('Lo-fi'))
    await chooseSort('Name')
    const pieces = catalog.pieces.filter((p) => p.style === 'lofi')
    const english = rows().map((r) => r.querySelector('.ml-name-text')!.textContent)
    await view.rerender({ lang: 'fr' })
    const names = JSON.parse(readFileSync(join(root, 'i18n/fr.json'), 'utf8')).pieces
    const expected = sortPieces(catalog, pieces, 'name', 'fr', names).map(
      (p) => names[p.id]?.[0] ?? p.name,
    )
    expect(expected).not.toEqual(english)
    await waitFor(() =>
      expect(rows().map((r) => r.querySelector('.ml-name-text')!.textContent)).toEqual(expected),
    )
  })

  it('the library lists pieces with style, moods, length, BPM and author', async () => {
    await mount()
    const first = sortPieces(catalog, catalog.pieces, 'popularity', 'en')[0]!
    expect(count()).toBe(`${total} of ${total} pieces`)
    // rows come 60 at a time
    expect(rows().length).toBe(60)
    const row = rows()[0]!
    expect(row.querySelector('.ml-name-text')!.textContent).toBe(first.name)
    expect(row.querySelector('.ml-col-style')!.textContent).toBe('Classical era (c. 1750–1820)')
    expect([...row.querySelectorAll('.ml-tag')].map((t) => t.textContent?.toLowerCase())).toEqual(
      first.moods.slice(0, 3),
    )
    const minutes = `${Math.floor(Math.round(first.seconds) / 60)}:${String(Math.round(first.seconds) % 60).padStart(2, '0')}`
    expect(row.textContent).toContain(minutes)
    expect(row.querySelector('.ml-col-num[title]')!.textContent).toBe(
      new Intl.NumberFormat('en').format(first.bpm),
    )
    expect(row.querySelector('.ml-col-author')!.textContent).toBe(catalog.authors[first.author])
    expect(!!row.querySelector('.ml-loop')).toBe(first.loop)
    await fireEvent.click(button('Show more'))
    expect(rows().length).toBe(120)
  })

  it('translated classical names can be searched and opened after a live language switch', async () => {
    const view = await mount()
    const id = 'classical-beethoven-symphony-9-4'
    const piece = catalog.pieces.find((piece) => piece.id === id)!
    for (const lang of ['zh', 'fr', 'es', 'ja', 'ko']) {
      const translations = JSON.parse(
        readFileSync(join(root, '..', 'translations', `${lang}.json`), 'utf8'),
      )
      const { name } = translations.pieces[id]
      await view.rerender({ lang })
      await fireEvent.input(document.querySelector('input[type=search]')!, {
        target: { value: name },
      })
      await waitFor(() => expect(rows()).toHaveLength(1))
      await waitFor(() => expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toBe(name))
      await fireEvent.click(rows()[0]!.querySelector('.ml-open')!)
      await waitFor(() =>
        expect(view.onOpen).toHaveBeenLastCalledWith({
          id,
          name: piece.name,
          text: expect.any(String),
        }),
      )
      const opened = view.onOpen.mock.lastCall![0]
      expect(parseMusicFile(opened.text).meta.title).toBe(piece.name)
    }
  })

  it('a search narrows the list and a chip filters it', async () => {
    await mount()
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!
    await fireEvent.input(search, { target: { value: 'Korean' } })
    const korean = catalog.pieces.filter((p) =>
      ['korean-traditional', 'k-pop', 'east-asian'].includes(p.style),
    )
    await waitFor(() => expect(rows().length).toBeGreaterThanOrEqual(Math.min(60, korean.length)))
    for (const row of rows().slice(0, 20))
      expect(['Korean traditional', 'K-pop', 'East Asian']).toContain(
        row.querySelector('.ml-col-style')!.textContent,
      )
    await fireEvent.input(search, { target: { value: '' } })
    await fireEvent.click(button('Loops'))
    const loops = catalog.pieces.filter((p) => p.loop).length
    await waitFor(() => expect(count()).toMatch(new RegExp(`^${loops.toLocaleString('en')} of`)))
    expect(rows().every((row) => row.querySelector('.ml-loop'))).toBe(true)
    // a listed facet: Mood opens its chips with counts; choosing one is a removable chip
    await fireEvent.click(button(/^Mood/))
    await fireEvent.click(button(/^Warm \d/))
    const warmLoops = catalog.pieces.filter((p) => p.loop && p.moods.includes('warm')).length
    await waitFor(() => expect(count()).toMatch(new RegExp(`^${warmLoops} of`)))
    const remove = document.querySelector<HTMLButtonElement>('[aria-label="Remove filter: Warm"]')!
    await fireEvent.click(remove)
    await waitFor(() => expect(count()).toMatch(new RegExp(`^${loops.toLocaleString('en')} of`)))
    await fireEvent.click(button('Clear filters'))
    await waitFor(() =>
      expect(count()).toMatch(new RegExp(`^${catalog.pieces.length.toLocaleString('en')} of`)),
    )
  })

  it('a style on the left limits the list', async () => {
    await mount()
    const nav = document.querySelector('nav')!
    const celtic = [...nav.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Celtic (Irish and Scottish)'),
    )!
    await fireEvent.click(celtic)
    await waitFor(() =>
      expect(rows().length).toBe(catalog.pieces.filter((p) => p.style === 'celtic').length),
    )
    expect(celtic.getAttribute('aria-pressed')).toBe('true')
    // a region holds its styles
    const europe = [...nav.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Europe'),
    )!
    await fireEvent.click(europe)
    const european = new Set(catalog.styles.filter((s) => s.region === 'europe').map((s) => s.id))
    await waitFor(() =>
      expect(count()).toMatch(
        new RegExp(`^${catalog.pieces.filter((p) => european.has(p.style)).length} of`),
      ),
    )
  })

  it('Classical masterpieces lists the Canon without a source line and keeps its source tooltip', async () => {
    await mount()
    const nav = document.querySelector('nav')!
    const entries = [...nav.querySelectorAll('button')]
    const classical = entries.find((b) => b.textContent?.startsWith('Classical masterpieces'))!
    // right after All music
    expect(entries.indexOf(classical)).toBe(1)
    await fireEvent.click(classical)
    const pieces = catalog.pieces.filter((p) => p.collection === 'classical')
    await waitFor(() => expect(rows().length).toBe(Math.min(60, pieces.length)))
    expect(classical.getAttribute('aria-pressed')).toBe('true')
    const canon = rows().find((row) => row.textContent?.includes('Canon in D'))!
    expect(canon.querySelector('.ml-col-style')!.textContent).toBe('Baroque (c. 1600–1750)')
    expect(canon.querySelector('.ml-col-author')!.textContent).toBe('Johann Pachelbel')
    expect(canon.querySelector('.ml-source')).toBeNull()
    expect(canon.textContent).not.toContain('public-domain')
    expect(canon.querySelector('.ml-name-text')!.getAttribute('title')).toBe(
      'Johann Pachelbel · from a public-domain score',
    )
    // a baroque-style piece composed for the library is not listed
    const baroque = catalog.pieces.find((p) => p.style === 'baroque' && !p.collection)!
    expect(rows().some((row) => row.textContent?.includes(baroque.name))).toBe(false)
    // other rows have no source line
    await fireEvent.click(entries[0]!)
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: baroque.name },
    })
    await waitFor(() => expect(rows().length).toBe(1))
    const original = rows().find(
      (row) => row.querySelector('.ml-name-text')!.textContent === baroque.name,
    )!
    expect(original.querySelector('.ml-source')).toBeNull()
  })

  it('classical and original styles have separate navigation and unambiguous paths', async () => {
    await mount()
    const nav = document.querySelector('nav')!
    const entries = [...nav.querySelectorAll('button')]
    const period = entries.find((b) => b.textContent?.startsWith('Baroque (c.'))!
    const original = entries.find((b) => b.textContent?.startsWith('Baroque and classical'))!
    await fireEvent.click(period)
    const expected = catalog.pieces.filter((p) => p.style === 'classical:baroque')
    await waitFor(() => expect(rows()).toHaveLength(Math.min(60, expected.length)))
    expect(rows().some((row) => row.textContent?.includes('Canon in D'))).toBe(true)
    expect(
      rows().every(
        (row) => row.querySelector('.ml-col-style')!.textContent === 'Baroque (c. 1600–1750)',
      ),
    ).toBe(true)
    await fireEvent.click(original)
    await waitFor(() => expect(rows().length).toBeGreaterThan(1))
    expect(rows().some((row) => row.textContent?.includes('Canon in D'))).toBe(false)
    expect(
      rows().every(
        (row) => row.querySelector('.ml-col-style')!.textContent === 'Baroque and classical',
      ),
    ).toBe(true)
  })

  it('choosing a classical period and opening its piece gives the host the real score', async () => {
    const { onOpen } = await mount()
    for (const style of catalog.styles.filter((style) => style.group === 'classical')) {
      await fireEvent.click(button(style.name))
      const pieces = catalog.pieces.filter((piece) => piece.style === style.id)
      await waitFor(() => expect(rows()).toHaveLength(Math.min(60, pieces.length)))
      expect(count()).toBe(`${pieces.length} of ${total} pieces`)
      const first = sortPieces(catalog, pieces, 'popularity', 'en')[0]!
      await fireEvent.click(rows()[0]!.querySelector<HTMLButtonElement>('[title^="Open a copy"]')!)
      await waitFor(() =>
        expect(onOpen).toHaveBeenLastCalledWith(
          expect.objectContaining({ id: first.id, name: first.name }),
        ),
      )
      const file = onOpen.mock.calls.at(-1)![0] as { text: string }
      const doc = parseMusicFile(file.text)
      expect(doc.meta.title).toBe(first.name)
      expect(doc.meta.composer).toBe(catalog.authors[first.author])
      expect(doc.meta.source!.license).toMatch(/^(CC0|public-domain)$/)
    }
  })

  it('Author filters human and model pieces together with search and other filters', async () => {
    const view = await mount()
    await fireEvent.click(button('Author'))
    const choices = () => [...document.querySelectorAll<HTMLButtonElement>('.ml-popover .ml-chip')]
    const models = [
      ...new Set(
        catalog.pieces.filter((p) => !p.collection).map((p) => catalog.authors[p.author]!),
      ),
    ]
    for (const model of models)
      expect(choices().some((b) => b.textContent?.startsWith(model))).toBe(true)
    expect(choices().some((b) => b.textContent?.includes('Johann Pachelbel'))).toBe(false)
    await fireEvent.click(button(/^Not AI \d+$/))
    await waitFor(() => expect(rows()).toHaveLength(60))
    expect(rows()[0]!.querySelector('.ml-col-author')!.textContent).toBe(
      catalog.authors[popular[0]!.author],
    )
    await fireEvent.click(button('Done'))
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!
    await fireEvent.input(search, { target: { value: 'Pachelbel' } })
    await fireEvent.click(button('Medium'))
    await waitFor(() => expect(rows()).toHaveLength(1))
    await fireEvent.input(search, { target: { value: 'Irish' } })
    await waitFor(() => expect(rows()).toHaveLength(0))
    await fireEvent.click(document.querySelector('[aria-label="Remove filter: Not AI"]')!)
    await waitFor(() => expect(rows().length).toBeGreaterThan(0))
    await fireEvent.click(button('Clear filters'))
    await fireEvent.input(search, { target: { value: '' } })
    await fireEvent.click(button('Author'))
    const model = models[0]!
    await fireEvent.click(choices().find((b) => b.textContent?.startsWith(model))!)
    await waitFor(() =>
      expect(
        rows().every((row) => row.querySelector('.ml-col-author')!.textContent === model),
      ).toBe(true),
    )
    await view.rerender({ lang: 'zh' })
    await waitFor(() =>
      expect(document.querySelector('[data-facet-button="author"]')!.textContent).toContain('作者'),
    )
    await fireEvent.click(button('清除筛选'))
    await waitFor(() =>
      expect(choices().some((b) => b.textContent?.startsWith('非 AI'))).toBe(true),
    )
  })

  it('▶ previews a row and another row switches the preview', async () => {
    const { player } = await mount()
    const [first, second] = rows()
    await fireEvent.click(first!.querySelector('.ml-play')!)
    expect(player.calls).toEqual([popular[0]!.id])
    await waitFor(() =>
      expect(first!.querySelector('.ml-play')!.getAttribute('aria-label')).toBe(
        `Stop ${popular[0]!.name}`,
      ),
    )
    expect(parseMusicFile(player.loaded[0]!).meta.title).toBe(popular[0]!.name)
    await fireEvent.click(second!.querySelector('.ml-play')!)
    expect(player.calls).toEqual([popular[0]!.id, popular[1]!.id])
    await waitFor(() =>
      expect(first!.querySelector('.ml-play')!.getAttribute('aria-label')).toBe(
        `Play ${popular[0]!.name}`,
      ),
    )
  })

  it('Open hands a copy of the piece to the host', async () => {
    const { onOpen } = await mount()
    const piece = popular[3]!
    await fireEvent.click(rows()[3]!.querySelector('.ml-open')!)
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1))
    const given = onOpen.mock.calls[0]![0] as { id: string; name: string; text: string }
    expect(given.id).toBe(piece.id)
    expect(given.name).toBe(piece.name)
    expect(parseMusicFile(given.text).meta.composer).toBe(catalog.authors[piece.author])
  })
})
