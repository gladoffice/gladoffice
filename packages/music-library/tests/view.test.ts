// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The library view (docs/spec/music-library.md, Library view).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  composersText,
  freeLicenseOf,
  importMusicXml,
  parseMusicFile,
} from '@gladoffice/music-core'
import { modelOf } from '@gladoffice/platform/author-model'
import { SoundOutputError } from '@gladoffice/platform/sound-output'
import MusicLibrary from '../src/MusicLibrary.svelte'
import type { LibraryCatalog } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { authorGroups, lengthBand, tempoBand } from '../src/facets'
import { sortPieces } from '../src/sort'
import { FakePlayer } from './fake-player.svelte'
import {
  LIBRARY as root,
  diskFiles as files,
  servedCatalog,
  servedNames,
  servedSearch,
} from './served'

const catalog = servedCatalog()
/** the title's total counts the shards' pieces too (Collections, Video scores) */
const total = (
  catalog.pieces.length + (catalog.shards ?? []).reduce((n, shard) => n + shard.pieces, 0)
).toLocaleString('en')
/** the pieces' own tags, which search.json holds (Served files) */
const { tags } = servedSearch()
const tagged = (tag: string) => catalog.pieces.filter((p) => tags?.[p.id]?.includes(tag)).length
const popular = sortPieces(catalog, catalog.pieces, 'popularity', 'en')

afterEach(cleanup)

async function mount(onOpen = vi.fn(), params = '') {
  const player = new FakePlayer()
  const onParamsChange = vi.fn()
  const view = render(MusicLibrary, {
    props: { lang: 'en', files: files(), player, onOpen, onClose: vi.fn(), params, onParamsChange },
  })
  await waitFor(() => expect(view.container.ownerDocument.querySelector('.ml-rows')).toBeTruthy())
  return { ...view, player, onOpen, onParamsChange }
}
const rows = () => [...document.querySelectorAll<HTMLElement>('.ml-rows > li')]
const count = () => document.querySelector('.ml-count')!.textContent
/** a button, or a link of the left column or a popover (rows' links are left out) */
const button = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLElement>('button, nav a, .ml-popover a')].find((b) =>
    typeof name === 'string'
      ? b.textContent?.trim().startsWith(name)
      : name.test(b.textContent ?? ''),
  )!

async function chooseSort(name: string) {
  await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-facet-button="sort"]')!)
  const option = [...document.querySelectorAll<HTMLAnchorElement>('.ml-popover a')].find(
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
    const position = catalog.pieces.findIndex((piece) => piece.id === background.id)
    // the classical pieces come first: show pages of 60 until the first original is in view
    for (let i = 0; i < Math.ceil((position + 1) / 60) - 1; i++)
      await fireEvent.click(button('Show more'))
    expect(rows()[position]!.querySelector('.ml-name-text')!.textContent).toBe(background.name)
    expect(rows()[position]!.querySelector('.ml-col-style')!.textContent).toBe('Ambient')
  })

  it('the sort control reorders filtered search results and keeps its choice across categories', async () => {
    await mount()
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: 'Chopin' },
    })
    await fireEvent.click(button('Classical masterpieces'))
    // Chopin's pieces and Schumann's "Chopin" from Carnaval
    const pieces = catalog.pieces.filter(
      (p) => catalog.authors[p.author] === 'Frédéric Chopin' || p.name.includes('Chopin'),
    )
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
    const names = servedNames('fr').pieces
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
    // All music is the main library; the total counts the Video scores too
    expect(count()).toBe(`${catalog.pieces.length.toLocaleString('en')} of ${total} pieces`)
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
    const phone = row.querySelector('.ml-phone-meta')!
    expect(phone.getAttribute('title')).toBe(phone.textContent)
    expect(row.querySelector('.ml-col-num[title]')!.textContent).toBe(
      new Intl.NumberFormat('en').format(first.bpm),
    )
    // a composer's short name, the full one on hover (Composer names)
    await waitFor(() =>
      expect(row.querySelector('.ml-col-author [aria-hidden]')!.textContent).toBe('Beethoven'),
    )
    expect(row.querySelector('.ml-col-author')!.getAttribute('title')).toBe(
      catalog.authors[first.author],
    )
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

  it('Escape after a press in a filter list closes the list, not the view', async () => {
    await mount()
    await fireEvent.click(button(/^Mood/))
    expect(document.querySelector('.ml-popover')).toBeTruthy()
    // Safari focuses no chip on a press: Escape reaches the dialog as its cancel
    const cancel = new Event('cancel', { cancelable: true })
    document.querySelector('dialog')!.dispatchEvent(cancel)
    await waitFor(() => expect(document.querySelector('.ml-popover')).toBeNull())
    expect(cancel.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(document.querySelector('[data-facet-button="mood"]'))
    // with no list open, Escape closes the view as before
    const next = new Event('cancel', { cancelable: true })
    document.querySelector('dialog')!.dispatchEvent(next)
    expect(next.defaultPrevented).toBe(false)
  })

  it('the tempo and length chips are labelled with symbols', async () => {
    await mount()
    const chips = [...document.querySelectorAll<HTMLButtonElement>('.ml-chip')].map((b) =>
      b.textContent!.trim(),
    )
    for (const label of [
      'Slow (<80 BPM)',
      'Medium (80–119 BPM)',
      'Fast (≥120 BPM)',
      '<30 s',
      '30 s – 1 min',
      '1 – 3 min',
      '>3 min',
    ])
      expect(chips).toContain(label)
  })

  it('the tempo and length chips filter by their bands and combine', async () => {
    await mount()
    // browsing lists the main library's pieces (a shard's stay in its own category)
    const browsed = catalog.pieces
    await fireEvent.click(button('Slow (<80 BPM)'))
    const slow = browsed.filter((p) => tempoBand(p.bpm) === 'slow')
    await waitFor(() =>
      expect(count()).toMatch(new RegExp(`^${slow.length.toLocaleString('en')} of`)),
    )
    expect(button('Slow (<80 BPM)').getAttribute('aria-pressed')).toBe('true')
    await fireEvent.click(button('1 – 3 min'))
    const slowLong = slow.filter((p) => lengthBand(p.seconds) === 'long')
    await waitFor(() =>
      expect(count()).toMatch(new RegExp(`^${slowLong.length.toLocaleString('en')} of`)),
    )
    await fireEvent.click(button('Slow (<80 BPM)'))
    const long = browsed.filter((p) => lengthBand(p.seconds) === 'long')
    await waitFor(() =>
      expect(count()).toMatch(new RegExp(`^${long.length.toLocaleString('en')} of`)),
    )
  })

  it('the Games filter lists game scenes and genres and filters every style by them', async () => {
    const { onParamsChange } = await mount()
    await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-facet-button="tag"]')!)
    const chips = [...document.querySelectorAll<HTMLElement>('.ml-popover button.ml-chip')].map(
      (chip) => chip.textContent!.replace(/\s*[\d,]+$/, ''),
    )
    // scenes first, in the vocabulary's order; no occasion or topic
    expect(chips.indexOf('Battle')).toBeLessThan(chips.indexOf('Pixel and 8-bit'))
    expect(chips).not.toContain('Business')
    await fireEvent.click(button(/^Pixel and 8-bit \d/))
    const pixel = tagged('pixel')
    await waitFor(() => expect(count()).toMatch(new RegExp(`^${pixel} of`)))
    expect(onParamsChange).toHaveBeenLastCalledWith('tag=pixel')
    expect(document.querySelector('[aria-label="Remove filter: Pixel and 8-bit"]')).toBeTruthy()
  })

  it('an address with a tag loads the tags and filters by them', async () => {
    // no style carries `wedding`: only search.json's tags find these pieces
    const wedding = tagged('wedding')
    expect(wedding).toBeGreaterThan(0)
    const { onParamsChange } = await mount(vi.fn(), 'tag=wedding')
    await waitFor(() => expect(count()).toMatch(new RegExp(`^${wedding} of`)))
    expect(onParamsChange).not.toHaveBeenCalled()
  })

  it('a style on the left limits the list', async () => {
    await mount()
    const nav = document.querySelector('nav')!
    const celtic = [...nav.querySelectorAll('a')].find((b) =>
      b.textContent?.startsWith('Celtic (Irish and Scottish)'),
    )!
    await fireEvent.click(celtic)
    await waitFor(() =>
      expect(rows().length).toBe(catalog.pieces.filter((p) => p.style === 'celtic').length),
    )
    expect(celtic.getAttribute('aria-current')).toBe('page')
    // a region holds its styles
    const europe = [...nav.querySelectorAll('a')].find((b) => b.textContent?.startsWith('Europe'))!
    await fireEvent.click(europe)
    const european = new Set(catalog.styles.filter((s) => s.region === 'europe').map((s) => s.id))
    await waitFor(() =>
      expect(count()).toMatch(
        new RegExp(`^${catalog.pieces.filter((p) => european.has(p.style)).length} of`),
      ),
    )
  })

  it('Classical masterpieces lists the Canon without a source line; its name tooltip is the full name', async () => {
    await mount()
    const nav = document.querySelector('nav')!
    const entries = [...nav.querySelectorAll('a')]
    const classical = entries.find((b) => b.textContent?.startsWith('Classical masterpieces'))!
    // right after All music
    expect(entries.indexOf(classical)).toBe(1)
    await fireEvent.click(classical)
    expect(classical.title).toBe('Classical masterpieces')
    const pieces = catalog.pieces.filter((p) => p.collection === 'classical')
    await waitFor(() => expect(rows().length).toBe(Math.min(60, pieces.length)))
    expect(classical.getAttribute('aria-current')).toBe('page')
    const canon = rows().find((row) => row.textContent?.includes('Canon in D'))!
    expect(canon.querySelector('.ml-col-style')!.textContent).toBe('Baroque (c. 1600–1750)')
    expect(canon.querySelector('.ml-col-author')!.getAttribute('title')).toBe('Johann Pachelbel')
    expect(canon.querySelector('.ml-source')).toBeNull()
    expect(canon.textContent).not.toContain('public-domain')
    const canonName = canon.querySelector('.ml-name-text')!
    expect(canonName.getAttribute('title')).toBe(canonName.textContent)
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
    const entries = [...nav.querySelectorAll('a')]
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
      expect(count()).toBe(`${pieces.length.toLocaleString('en')} of ${total} pieces`)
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
      expect(composersText(doc.meta)).toBe(catalog.authors[first.author])
      expect(freeLicenseOf(doc.meta)).toMatch(/^(CC0|public-domain)$/)
    }
  })

  /** the Author list's value chips, the group buttons left out */
  const choices = () => [
    ...document.querySelectorAll<HTMLButtonElement>(
      '.ml-popover .ml-popover-chips:not(.ml-author-groups) .ml-chip',
    ),
  ]
  const choiceLabels = () => choices().map((b) => b.textContent!.replace(/ [\d,]+$/, ''))
  const registry = JSON.parse(
    readFileSync(join(import.meta.dirname, '..', 'composers', 'composers.json'), 'utf8'),
  ) as { composers: { id: string; short: string }[] }
  const shortName = (id: string) => registry.composers.find((c) => c.id === id)!.short
  // the chips as the view orders them: most pieces first, a tie by its label
  const pieceCount = (id: string) =>
    catalog.pieces.filter(
      (p) =>
        p.collection === 'classical' &&
        (catalog.composerIds?.[p.author] || catalog.authors[p.author]) === id,
    ).length
  const chipLabels = (ids: string[]) =>
    [...ids]
      .sort((a, b) => pieceCount(b) - pieceCount(a) || shortName(a).localeCompare(shortName(b)))
      .map(shortName)

  it('Author filters human and model pieces together with search and other filters', async () => {
    const view = await mount()
    await fireEvent.click(button('Author'))
    const authors = new Set(
      catalog.pieces.filter((p) => !p.collection).map((p) => catalog.authors[p.author]!),
    )
    const models = [...new Set([...authors].map(modelOf))]
    expect(models.length).toBeLessThan(authors.size)
    // the composers with 20 pieces or more by count, Other classical composers, then one chip
    // per model, its effort left out (Author filter)
    const { listed } = authorGroups(catalog)
    await waitFor(() =>
      expect(choiceLabels().slice(0, listed.length + 1)).toEqual([
        ...chipLabels(listed),
        'Other classical composers',
      ]),
    )
    expect(
      choiceLabels()
        .slice(listed.length + 1)
        .sort(),
    ).toEqual([...models].sort())
    expect(choiceLabels()).not.toContain('Pachelbel')
    await fireEvent.click(button(/^Other classical composers [\d,]+$/))
    await waitFor(() => expect(rows()).toHaveLength(60))
    await fireEvent.click(button('Done'))
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!
    await fireEvent.input(search, { target: { value: 'Pachelbel' } })
    await fireEvent.click(button('Medium'))
    // the Canon and a Magnificat fugue
    await waitFor(() => expect(rows()).toHaveLength(2))
    await fireEvent.input(search, { target: { value: 'Irish' } })
    await waitFor(() => expect(rows()).toHaveLength(0))
    await fireEvent.click(
      document.querySelector('[aria-label="Remove filter: Other classical composers"]')!,
    )
    await waitFor(() => expect(rows().length).toBeGreaterThan(0))
    await fireEvent.click(button('Clear filters'))
    await fireEvent.input(search, { target: { value: '' } })
    await fireEvent.click(button('Author'))
    const model = models[0]!
    await fireEvent.click(choices().find((b) => b.textContent?.startsWith(model))!)
    await waitFor(() =>
      expect(
        rows().every((row) => modelOf(row.querySelector('.ml-col-author')!.textContent!) === model),
      ).toBe(true),
    )
    await view.rerender({ lang: 'zh' })
    await waitFor(() =>
      expect(document.querySelector('[data-facet-button="author"]')!.textContent).toContain('作者'),
    )
    await fireEvent.click(button('清除筛选'))
    await waitFor(() => expect(choiceLabels()).toContain('其他古典作曲家'))
  })

  it('the Classical and AI buttons choose their groups and light up only while all their values are chosen', async () => {
    await mount()
    await fireEvent.click(button('Author'))
    const group = (key: 'classical' | 'ai') =>
      document.querySelector<HTMLButtonElement>(`[data-author-group="author_group_${key}"]`)!
    const pressed = (key: 'classical' | 'ai') => group(key).getAttribute('aria-pressed')
    const chip = (label: string) =>
      choices().find((b) => b.textContent!.replace(/ [\d,]+$/, '') === label)!
    const { listed, models } = authorGroups(catalog)
    expect(group('classical').textContent).toBe('Classical')
    expect(group('ai').textContent).toBe('AI')
    expect(pressed('classical')).toBe('false')
    await fireEvent.click(group('classical'))
    expect(pressed('classical')).toBe('true')
    expect(pressed('ai')).toBe('false')
    const badge = () => document.querySelector('[data-facet-button="author"] .ml-badge')
    expect(badge()!.textContent).toBe(String(listed.length + 1))
    // the highlight follows the values: one dropped turns it off, chosen again turns it on
    await fireEvent.click(chip('Other classical composers'))
    expect(pressed('classical')).toBe('false')
    await fireEvent.click(chip('Other classical composers'))
    expect(pressed('classical')).toBe('true')
    await fireEvent.click(group('classical'))
    expect(pressed('classical')).toBe('false')
    expect(badge()).toBeNull()
    // the models listed, the video scores' too once their shard is in
    const listedModels = choices().length - listed.length - 1
    expect(listedModels).toBeGreaterThanOrEqual(models.size)
    await fireEvent.click(group('ai'))
    expect(pressed('ai')).toBe('true')
    // the video scores' models count once their shard is in
    await waitFor(() =>
      expect(badge()!.textContent).toBe(String(choices().length - listed.length - 1)),
    )
    await fireEvent.click(group('ai'))
    expect(pressed('ai')).toBe('false')
  })

  it('a group chosen under one style stays whole under All music', async () => {
    const { onParamsChange } = await mount()
    const { listed } = authorGroups(catalog)
    await fireEvent.click(button('Baroque (c.'))
    await fireEvent.click(button('Author'))
    // Baroque lists only a few of the listed composers
    await waitFor(() => expect(choices().length).toBeLessThan(listed.length + 1))
    const classical = () =>
      document.querySelector<HTMLButtonElement>('[data-author-group="author_group_classical"]')!
    await fireEvent.click(classical())
    expect(classical().getAttribute('aria-pressed')).toBe('true')
    const badge = () => document.querySelector('[data-facet-button="author"] .ml-badge')
    expect(badge()!.textContent).toBe(String(listed.length + 1))
    await waitFor(() =>
      expect(onParamsChange).toHaveBeenLastCalledWith('style=classical:baroque&author=human'),
    )
    await fireEvent.click(button('Done'))
    await fireEvent.click(button('All music'))
    await waitFor(() => expect(onParamsChange).toHaveBeenLastCalledWith('author=human'))
    await fireEvent.click(button('Author'))
    expect(classical().getAttribute('aria-pressed')).toBe('true')
    expect(choices().filter((b) => b.getAttribute('aria-pressed') === 'true')).toHaveLength(
      listed.length + 1,
    )
  })

  it('an address with author=human or author=ai opens with its group lit and every value chosen', async () => {
    const { listed } = authorGroups(catalog)
    const human = [...chipLabels(listed), 'Other classical composers']
    const chosen = (value: boolean) =>
      choiceLabels().filter((_, at) => choices()[at]!.getAttribute('aria-pressed') === `${value}`)
    for (const [word, key] of [
      ['human', 'classical'],
      ['ai', 'ai'],
    ] as const) {
      const { onParamsChange } = await mount(vi.fn(), `author=${word}`)
      await fireEvent.click(button('Author'))
      await waitFor(() =>
        expect(
          document
            .querySelector(`[data-author-group="author_group_${key}"]`)
            ?.getAttribute('aria-pressed'),
        ).toBe('true'),
      )
      // exactly the group's values are chosen
      await waitFor(() => expect(word === 'human' ? chosen(true) : chosen(false)).toEqual(human))
      expect(choices().length).toBeGreaterThan(human.length)
      // the address keeps its group word
      expect(onParamsChange).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it("a row's composer links to that composer's own filter", async () => {
    await mount()
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!
    await fireEvent.input(search, { target: { value: 'Pachelbel' } })
    await waitFor(() => expect(rows()).toHaveLength(2))
    const link = rows()[0]!.querySelector<HTMLAnchorElement>('a.ml-col-author')!
    expect(link.getAttribute('href')).toMatch(/author=pachelbel(&|$)/)
    await fireEvent.click(link)
    await waitFor(() =>
      expect(document.querySelector('[aria-label="Remove filter: Pachelbel"]')).not.toBeNull(),
    )
    // listed in the Author list with its pieces, though it has fewer than 20
    await fireEvent.click(button('Author'))
    const chip = () => choices().find((b) => b.textContent!.startsWith('Pachelbel '))
    await waitFor(() => expect(chip()?.textContent).toBe('Pachelbel 2'))
    expect(chip()!.getAttribute('aria-pressed')).toBe('true')
  })

  it('a preview without a sound output says what to connect', async () => {
    const { player, container } = await mount()
    player.error = new SoundOutputError()
    await waitFor(() =>
      expect(container.ownerDocument.querySelector('.ml-message')?.textContent).toMatch(
        /^The browser could not open a sound output/,
      ),
    )
  })

  it('▶ previews a row and another row switches the preview', async () => {
    const { player } = await mount()
    const [first, second] = rows()
    // pointing at ▶ gets the piece ready without playing it
    await fireEvent.pointerEnter(first!.querySelector('.ml-play')!)
    expect(player.prepared).toEqual([popular[0]!.id])
    expect(player.calls).toEqual([])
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
    expect(composersText(parseMusicFile(given.text).meta)).toBe(catalog.authors[piece.author])
  })

  /** the package's files with Für Elise's score in the MusicXML pack (MusicXML pack) */
  function scored() {
    const fetched: string[] = []
    const served = new LibraryFiles(async (url) => {
      const path = decodeURIComponent(url.split('/library/')[1]!)
      fetched.push(path)
      if (path === 'scores/classical-beethoven-fur-elise.mxl')
        return new Response(new Uint8Array([80, 75, 3, 4]))
      if (!/^classical-\d+-[0-9a-f]{8}\/catalog\.json$/.test(path))
        return new Response(readFileSync(join(root, path)))
      // only Für Elise has a score
      const shard = JSON.parse(readFileSync(join(root, path), 'utf8')) as LibraryCatalog
      for (const piece of shard.pieces) delete piece.score
      for (const piece of shard.pieces)
        if (piece.id === 'classical-beethoven-fur-elise') piece.score = 1
      return new Response(JSON.stringify(shard))
    })
    return { served, fetched }
  }
  async function mountScored() {
    const { served, fetched } = scored()
    const onDownload = vi.fn()
    render(MusicLibrary, {
      props: {
        lang: 'en',
        files: served,
        player: new FakePlayer(),
        onOpen: vi.fn(),
        onDownload,
        onClose: vi.fn(),
      },
    })
    await waitFor(() => expect(rows().length).toBeGreaterThan(0))
    return { onDownload, fetched }
  }
  const menuRows = () =>
    [...document.querySelectorAll<HTMLButtonElement>('.gladoffice-menu [role="menuitem"]')].map(
      (row) => row.textContent?.trim(),
    )

  it("a piece downloads as .gladmusic or as its MusicXML score from the row's menu", async () => {
    const { onDownload, fetched } = await mountScored()
    const elise = rows()[0]!
    expect(elise.querySelector('.ml-name-text')!.textContent).toBe('Für Elise, WoO 59')
    const menu = elise.querySelector<HTMLButtonElement>('.ml-download')!
    expect(menu.textContent).toContain('Download')
    expect(menu.title).toBe('Download Für Elise, WoO 59')
    await fireEvent.click(menu)
    expect(menuRows()).toEqual(['GladOffice music (.gladmusic)', 'MusicXML (.mxl)'])
    await fireEvent.click(document.querySelectorAll<HTMLElement>('[role="menuitem"]')[1]!)
    await waitFor(() => expect(onDownload).toHaveBeenCalledOnce())
    expect(fetched).toContain('scores/classical-beethoven-fur-elise.mxl')
    const score = onDownload.mock.calls[0]![0] as { name: string; bytes: Uint8Array }
    expect(score.name).toBe('Für Elise, WoO 59.mxl')
    expect([...score.bytes]).toEqual([80, 75, 3, 4])
    // the library file, as Open gives it
    await fireEvent.click(menu)
    await fireEvent.click(document.querySelectorAll<HTMLElement>('[role="menuitem"]')[0]!)
    await waitFor(() => expect(onDownload).toHaveBeenCalledTimes(2))
    const own = onDownload.mock.calls[1]![0] as { name: string; bytes: Uint8Array }
    expect(own.name).toBe('Für Elise, WoO 59.gladmusic')
    expect(parseMusicFile(new TextDecoder().decode(own.bytes)).meta.title).toBe('Für Elise, WoO 59')
    // a failed download says so in the library
    await fireEvent.click(menu)
    onDownload.mockRejectedValueOnce(new Error('disk full'))
    await fireEvent.click(document.querySelectorAll<HTMLElement>('[role="menuitem"]')[0]!)
    await waitFor(() =>
      expect(document.querySelector('.ml-message')!.textContent).toMatch(
        /could not download: disk full$/,
      ),
    )
  })

  it('a piece without a packed score downloads as MusicXML exported from the piece', async () => {
    const { onDownload, fetched } = await mountScored()
    const second = rows()[1]!
    const name = second.querySelector('.ml-name-text')!.textContent!
    await fireEvent.click(second.querySelector<HTMLButtonElement>('.ml-download')!)
    expect(menuRows()).toEqual(['GladOffice music (.gladmusic)', 'MusicXML (.mxl)'])
    await fireEvent.click(document.querySelectorAll<HTMLElement>('[role="menuitem"]')[1]!)
    await waitFor(() => expect(onDownload).toHaveBeenCalledOnce())
    const file = onDownload.mock.calls[0]![0] as { name: string; bytes: Uint8Array }
    expect(file.name).toBe(`${name}.mxl`)
    expect(fetched.some((path) => path.startsWith('scores/'))).toBe(false)
    // the music editor's export of the piece: the same notes when read back
    const piece = catalog.pieces.find((p) => p.name === name)!
    const back = await importMusicXml(file.bytes)
    const original = parseMusicFile(readFileSync(join(root, 'pieces', `${piece.id}.gladmusic`)))
    expect(back.doc.tracks.length).toBe(original.tracks.length)
  }, 60_000)

  it('Classical masterpieces offers no bulk score download, only each piece’s own', async () => {
    await mountScored()
    await fireEvent.click(button('Classical masterpieces'))
    await waitFor(() => expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toMatch(/./))
    const bulk = () =>
      [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) =>
        /\.zip$|\/scores\/?$/.test(a.getAttribute('href')!),
      )
    expect(bulk()).toEqual([])
    expect(document.body.textContent).not.toMatch(/All classical scores/)
    expect(rows()[0]!.querySelector('.ml-download')).not.toBeNull()
    await fireEvent.click(button(/^Classical era/))
    expect(bulk()).toEqual([])
  })

  it('a library that could not load says so, and Try again loads it', async () => {
    let fail = true
    const served = new LibraryFiles(async (url) => {
      const path = decodeURIComponent(url.split('/library/')[1]!)
      if (fail && path === 'catalog.json') return new Response('', { status: 503 })
      return new Response(readFileSync(join(root, path)))
    })
    const view = render(MusicLibrary, {
      props: {
        lang: 'en',
        files: served,
        player: new FakePlayer(),
        onOpen: vi.fn(),
        onClose: vi.fn(),
      },
    })
    await waitFor(() =>
      expect(document.querySelector('.ml-state')!.textContent).toContain(
        'The music library could not load: catalog.json: HTTP 503',
      ),
    )
    expect(rows()).toHaveLength(0)
    fail = false
    await fireEvent.click(button('Try again'))
    await waitFor(() => expect(rows().length).toBe(60))
    expect(count()).toBe(`${popular.length.toLocaleString('en')} of ${total} pieces`)
    expect(view.container.ownerDocument.querySelector('.ml-state')).toBeNull()
  })
})

describe('library links (docs/spec/music-library.md, Links)', () => {
  const navLink = (name: string) =>
    [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) =>
      a.textContent?.startsWith(name),
    )!
  const search = () => document.querySelector<HTMLInputElement>('input[type=search]')!
  const names = () => rows().map((r) => r.querySelector('.ml-name-text')!.textContent)

  it('opening the library at an address restores its view', async () => {
    const view = await mount(
      vi.fn(),
      'q=Chopin&style=classical&tempo=slow&sort=tempo&mood=glum-ish',
    )
    expect(search().value).toBe('Chopin')
    expect(document.querySelector('[data-facet-button="sort"]')!.textContent).toContain('Tempo')
    expect(navLink('Classical masterpieces').getAttribute('aria-current')).toBe('page')
    expect(button('Slow').getAttribute('aria-pressed')).toBe('true')
    const expected = sortPieces(
      catalog,
      catalog.pieces.filter((p) => catalog.authors[p.author] === 'Frédéric Chopin' && p.bpm < 80),
      'tempo',
      'en',
    )
    await waitFor(() => expect(names()).toEqual(expected.map((p) => p.name)))
    // the unknown mood is dropped from the address once the catalogue has loaded
    await waitFor(() =>
      expect(view.onParamsChange).toHaveBeenLastCalledWith(
        'q=Chopin&style=classical&tempo=slow&sort=tempo',
      ),
    )
    // an edited address while open restores that view
    await view.rerender({ params: 'style=celtic&loop=1' })
    await waitFor(() => expect(navLink('Celtic').getAttribute('aria-current')).toBe('page'))
    expect(search().value).toBe('')
    expect(button('Loops').getAttribute('aria-pressed')).toBe('true')
    expect(button('Slow').getAttribute('aria-pressed')).toBe('false')
    expect(document.querySelector('[data-facet-button="sort"]')!.textContent).toContain(
      'Popularity',
    )
  })

  it('changing the view replaces the address with its parameters', async () => {
    const { onParamsChange } = await mount()
    expect(onParamsChange).not.toHaveBeenCalled()
    await fireEvent.input(search(), { target: { value: 'rain' } })
    await waitFor(() => expect(onParamsChange).toHaveBeenLastCalledWith('q=rain'))
    await fireEvent.click(button('Loops'))
    await waitFor(() => expect(onParamsChange).toHaveBeenLastCalledWith('q=rain&loop=1'))
    await chooseSort('Name')
    await waitFor(() => expect(onParamsChange).toHaveBeenLastCalledWith('q=rain&loop=1&sort=name'))
    await fireEvent.click(navLink('Genres'))
    await waitFor(() =>
      expect(onParamsChange).toHaveBeenLastCalledWith('q=rain&style=other&loop=1&sort=name'),
    )
    await chooseSort('Popularity')
    await fireEvent.click(button('Clear filters'))
    await fireEvent.input(search(), { target: { value: '' } })
    await fireEvent.click(navLink('All music'))
    await waitFor(() => expect(onParamsChange).toHaveBeenLastCalledWith(''))
  })

  it('a sort chosen before the catalogue has loaded is kept when it loads', async () => {
    // hold the catalogue until the sort is chosen
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const slow = new LibraryFiles(async (url) => {
      const name = decodeURIComponent(url.split('/library/')[1]!)
      if (name === 'catalog.json') await held
      return new Response(readFileSync(join(root, name)))
    })
    const onParamsChange = vi.fn()
    render(MusicLibrary, {
      props: {
        lang: 'en',
        files: slow,
        player: new FakePlayer(),
        onOpen: vi.fn(),
        onClose: vi.fn(),
        params: '',
        onParamsChange,
      },
    })
    await chooseSort('Name')
    release()
    await waitFor(() => expect(document.querySelector('.ml-rows')).toBeTruthy())
    await waitFor(() => expect(onParamsChange).toHaveBeenLastCalledWith('sort=name'))
    expect(document.querySelector('[data-facet-button="sort"]')!.textContent).toContain('Name')
  })

  it('the left column and the sort choices are links that keep the other parameters', async () => {
    await mount(vi.fn(), 'q=rain&loop=1')
    const all = navLink('All music')
    expect(all.getAttribute('href')).toBe('#/music-lib?q=rain&loop=1')
    expect(all.getAttribute('aria-current')).toBe('page')
    expect(navLink('Celtic').getAttribute('href')).toBe('#/music-lib?q=rain&style=celtic&loop=1')
    expect(navLink('Celtic').hasAttribute('aria-current')).toBe(false)
    expect(document.querySelector('nav [aria-pressed]')).toBeNull()
    expect(document.querySelector('nav button')).toBeNull()
    await fireEvent.click(document.querySelector<HTMLButtonElement>('[data-facet-button="sort"]')!)
    const choices = [...document.querySelectorAll<HTMLAnchorElement>('.ml-popover a')]
    expect(choices.map((a) => a.getAttribute('href'))).toEqual(
      ['default', 'popularity', 'name', 'author', 'length', 'tempo'].map(
        (sort) => `#/music-lib?q=rain&loop=1${sort === 'popularity' ? '' : `&sort=${sort}`}`,
      ),
    )
    expect(
      choices.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent),
    ).toEqual(['Popularity'])
    // Space chooses as Enter does
    await fireEvent.keyDown(choices[2]!, { key: ' ' })
    expect(document.querySelector('[data-facet-button="sort"]')!.textContent).toContain('Name')
  })

  it('a modified click on a library link is left to the browser', async () => {
    const { onParamsChange } = await mount()
    const celtic = navLink('Celtic')
    for (const modifier of [
      { ctrlKey: true },
      { metaKey: true },
      { shiftKey: true },
      { button: 1 },
    ])
      // fireEvent returns false when the default was prevented
      expect(await fireEvent.click(celtic, modifier)).toBe(true)
    expect(navLink('All music').getAttribute('aria-current')).toBe('page')
    expect(onParamsChange).not.toHaveBeenCalled()
    expect(await fireEvent.click(celtic)).toBe(false)
    await waitFor(() => expect(celtic.getAttribute('aria-current')).toBe('page'))
  })

  it("a row's style, moods and author link to the library filtered by that value", async () => {
    const { onParamsChange } = await mount(vi.fn(), 'q=rain&sort=name')
    await waitFor(() => expect(rows().length).toBeGreaterThan(0))
    const original = (r: HTMLElement) =>
      catalog.pieces.find(
        (p) => p.name === r.querySelector('.ml-name-text')!.textContent && !p.collection,
      )
    const row = rows().find(original)!
    const piece = original(row)!
    const style = row.querySelector<HTMLAnchorElement>('a.ml-col-style')!
    expect(style.getAttribute('href')).toBe(`#/music-lib?style=${piece.style}&sort=name`)
    const moods = [...row.querySelectorAll<HTMLAnchorElement>('a.ml-tag')]
    expect(moods.map((a) => a.getAttribute('href'))).toEqual(
      piece.moods.slice(0, 3).map((mood) => `#/music-lib?mood=${mood}&sort=name`),
    )
    // the column shows the author with its effort and links to its model's filter
    const author = row.querySelector<HTMLAnchorElement>('a.ml-col-author')!
    expect(author.textContent).toBe(catalog.authors[piece.author])
    expect(author.getAttribute('href')).toBe(
      `#/music-lib?author=${encodeURIComponent(modelOf(catalog.authors[piece.author]!)).replace(/%20/g, '+')}&sort=name`,
    )
    // a composer links to its own filter, by its registry id (Author groups)
    await fireEvent.input(search(), { target: { value: 'Pachelbel' } })
    await waitFor(() => expect(rows().length).toBeGreaterThan(0))
    expect(rows()[0]!.querySelector('a.ml-col-author')!.getAttribute('href')).toBe(
      '#/music-lib?author=pachelbel&sort=name',
    )
    expect(rows()[0]!.querySelector('.ml-col-author')!.getAttribute('title')).toBe(
      'Johann Pachelbel',
    )
    // a click filters in place, on that value alone
    await fireEvent.click(rows()[0]!.querySelector('a.ml-col-style')!)
    await waitFor(() =>
      expect(onParamsChange).toHaveBeenLastCalledWith('style=classical:baroque&sort=name'),
    )
    expect(search().value).toBe('')
  })

  it('an AI-transcribed piece shows its label and print in the library', async () => {
    const name = 'Air on the G String — Orchestral Suite No. 3, BWV 1068, II'
    const print = 'Novello, Ewer and Co., 1888, pp. 164-165'
    const aiFiles = new LibraryFiles(async (url) => {
      const bytes = readFileSync(join(root, decodeURIComponent(url.split('/library/')[1]!)))
      // the main catalogue or a shard's (Served files)
      if (!url.endsWith('catalog.json')) return new Response(bytes)
      const served = JSON.parse(bytes.toString('utf8')) as LibraryCatalog
      for (const piece of served.pieces) if (piece.name === name) piece.aiTranscribedFrom = print
      return new Response(JSON.stringify(served))
    })
    render(MusicLibrary, {
      props: {
        lang: 'en',
        files: aiFiles,
        player: new FakePlayer(),
        onOpen: vi.fn(),
        onClose: vi.fn(),
        params: '',
        onParamsChange: vi.fn(),
      },
    })
    await waitFor(() => expect(document.querySelector('.ml-rows')).toBeTruthy())
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: 'Air on the G String' },
    })
    const row = () => rows().find((r) => r.querySelector('.ml-name-text')?.textContent === name)
    await waitFor(() => expect(row()).toBeTruthy())
    expect(rows().filter((r) => r.querySelector('.ml-ai'))).toHaveLength(1)
    const badge = row()!.querySelector('.ml-ai')!
    expect(badge.textContent).toBe('AI transcription')
    expect(badge.getAttribute('title')).toBe(
      `AI transcription — two independent readings agree; public-domain print: ${print}`,
    )
  })
})
