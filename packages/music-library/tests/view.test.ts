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

describe('library view', () => {
  it('choosing All music shows Classical masterpieces before Background pieces', async () => {
    await mount()
    await fireEvent.click(button('Classical masterpieces'))
    await waitFor(() => expect(rows().length).toBe(1))
    await fireEvent.click(button('All music'))
    await waitFor(() => expect(rows().length).toBe(60))
    expect(rows()[0]!.querySelector('.ml-name-text')!.textContent).toBe("Pachelbel's Canon")
    const background = catalog.pieces.find((piece) => !piece.collection)!
    expect(rows()[1]!.querySelector('.ml-name-text')!.textContent).toBe(background.name)
    expect(rows()[1]!.querySelector('.ml-col-style')!.textContent).toBe('Ambient')
  })

  it('the library lists pieces with style, moods, length, BPM and author', async () => {
    await mount()
    const first = catalog.pieces[0]!
    expect(count()).toBe(`${total} of ${total} pieces`)
    // rows come 60 at a time
    expect(rows().length).toBe(60)
    const row = rows()[0]!
    expect(row.querySelector('.ml-name-text')!.textContent).toBe(first.name)
    expect(row.querySelector('.ml-col-style')!.textContent).toBe(
      'Classical masterpieces › Baroque and classical',
    )
    expect([...row.querySelectorAll('.ml-tag')].map((t) => t.textContent?.toLowerCase())).toEqual(
      first.moods.slice(0, 3),
    )
    const minutes = `${Math.floor(Math.round(first.seconds) / 60)}:${String(Math.round(first.seconds) % 60).padStart(2, '0')}`
    expect(row.textContent).toContain(minutes)
    expect(row.textContent).toContain(String(first.bpm))
    expect(row.querySelector('.ml-col-author')!.textContent).toBe(catalog.authors[first.author])
    expect(!!row.querySelector('.ml-loop')).toBe(first.loop)
    await fireEvent.click(button('Show more'))
    expect(rows().length).toBe(120)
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
    await waitFor(() => expect(rows().length).toBe(pieces.length))
    expect(classical.getAttribute('aria-pressed')).toBe('true')
    const canon = rows().find((row) => row.textContent?.includes("Pachelbel's Canon"))!
    expect(canon.querySelector('.ml-col-style')!.textContent).toBe('Baroque and classical')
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
    await waitFor(() => expect(rows().length).toBe(60))
    const original = rows().find(
      (row) => row.querySelector('.ml-name-text')!.textContent === baroque.name,
    )!
    expect(original.querySelector('.ml-source')).toBeNull()
  })

  it('classical and original styles have separate navigation and unambiguous paths', async () => {
    await mount()
    const nav = document.querySelector('nav')!
    const periods = [...nav.querySelectorAll('button')].filter((b) =>
      b.textContent?.startsWith('Baroque and classical'),
    )
    expect(periods).toHaveLength(2)
    await fireEvent.click(periods[0]!)
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]!.textContent).toContain("Pachelbel's Canon")
    await fireEvent.click(periods[1]!)
    await waitFor(() => expect(rows().length).toBeGreaterThan(1))
    expect(rows().some((row) => row.textContent?.includes("Pachelbel's Canon"))).toBe(false)
    await fireEvent.click(button('All music'))
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!
    await fireEvent.input(search, { target: { value: 'baroque' } })
    await waitFor(() =>
      expect(rows()[0]!.querySelector('.ml-col-style')!.textContent).toContain(' › '),
    )
    const paths = rows().map((row) => row.querySelector('.ml-col-style')!.textContent)
    expect(paths).toContain('Classical masterpieces › Baroque and classical')
    expect(paths).toContain('Background › Baroque and classical')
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
    await fireEvent.click(button(/^Not AI 1$/))
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]!.querySelector('.ml-col-author')!.textContent).toBe('Johann Pachelbel')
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
    expect(player.calls).toEqual([catalog.pieces[0]!.id])
    await waitFor(() =>
      expect(first!.querySelector('.ml-play')!.getAttribute('aria-label')).toBe(
        `Stop ${catalog.pieces[0]!.name}`,
      ),
    )
    expect(parseMusicFile(player.loaded[0]!).meta.title).toBe(catalog.pieces[0]!.name)
    await fireEvent.click(second!.querySelector('.ml-play')!)
    expect(player.calls).toEqual([catalog.pieces[0]!.id, catalog.pieces[1]!.id])
    await waitFor(() =>
      expect(first!.querySelector('.ml-play')!.getAttribute('aria-label')).toBe(
        `Play ${catalog.pieces[0]!.name}`,
      ),
    )
  })

  it('Open hands a copy of the piece to the host', async () => {
    const { onOpen } = await mount()
    const piece = catalog.pieces[3]!
    await fireEvent.click(rows()[3]!.querySelector('.ml-open')!)
    await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1))
    const given = onOpen.mock.calls[0]![0] as { id: string; name: string; text: string }
    expect(given.id).toBe(piece.id)
    expect(given.name).toBe(piece.name)
    expect(parseMusicFile(given.text).meta.composer).toBe(catalog.authors[piece.author])
  })
})
