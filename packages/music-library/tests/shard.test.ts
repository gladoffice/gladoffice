// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Video scores shard (docs/spec/music-library.md, Served files and Collections, Video
// scores): the package's own files with a tiny shard of two pieces beside them.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MusicLibrary from '../src/MusicLibrary.svelte'
import type { LibraryCatalog, LibraryPiece } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { queryLibrary } from '../src/query'
import { FakePlayer } from './fake-player.svelte'
import { servedCatalog } from './served'

const root = join(import.meta.dirname, '..', 'library')
const read = (path: string) => readFileSync(join(root, path), 'utf8')
const main = JSON.parse(read('catalog.json')) as LibraryCatalog
/** the main catalogue as the view takes it, its listed shard joined in (Classical shard) */
const listed = servedCatalog().pieces.length
const source = main.pieces.find((piece) => piece.id === 'cinematic-01')!
const video = (id: string, name: string): LibraryPiece => ({
  ...source,
  id,
  name,
  author: 0,
  collection: 'video-score',
})
const shardFiles: Record<string, unknown> = {
  'catalog.json': {
    ...main,
    shards: [
      ...(main.shards ?? []).filter((shard) => shard.collection !== 'video-score'),
      { collection: 'video-score', path: 'video/', pieces: 2 },
    ],
  },
  'video/catalog.json': {
    license: main.license,
    version: 1,
    authors: ['GPT 6.2 Astra xhigh'],
    nameLangs: ['fr'],
    styles: [],
    pieces: [
      video('video-score-001', 'Zephyrine Opening'),
      video('video-score-002', 'Zephyrine Finale'),
    ],
  },
  'video/search.json': {
    license: main.license,
    descriptions: { 'video-score-001': 'Titles rise.', 'video-score-002': 'Credits roll.' },
    tags: { 'video-score-001': ['trailer'] },
  },
  'video/i18n/fr.json': {
    license: main.license,
    pieces: { 'video-score-001': ['Ouverture Zéphyrine', 'Les titres montent.'] },
  },
}

/** the package's files with the shard; `fetched` lists the paths asked for */
function library(shardFails = false) {
  const fetched: string[] = []
  const files = new LibraryFiles(async (url) => {
    const path = decodeURIComponent(url.split('/library/')[1]!)
    fetched.push(path)
    if (shardFails && path.startsWith('video/')) return new Response('', { status: 503 })
    if (path in shardFiles) return new Response(JSON.stringify(shardFiles[path]))
    const own = path.replace(/^pieces\/video-score-\d+/, `pieces/${source.id}`)
    return new Response(read(own))
  })
  return { files, fetched, shardLoaded: () => fetched.some((path) => path.startsWith('video/')) }
}

afterEach(cleanup)

describe('video scores shard', () => {
  it('a shard piece is found by id, the shard loaded only then', async () => {
    const { files, fetched, shardLoaded } = library()
    expect((await files.find('lofi-01'))?.piece.id).toBe('lofi-01')
    expect(await files.find('classical-pachelbel-canon')).toMatchObject({
      piece: { collection: 'classical' },
    })
    expect(shardLoaded()).toBe(false)
    const found = await files.find('video-score-002')
    expect(found?.piece).toMatchObject({ name: 'Zephyrine Finale', collection: 'video-score' })
    expect(found!.catalog.authors[found!.piece.author]).toBe('GPT 6.2 Astra xhigh')
    expect(fetched).toContain('video/catalog.json')
    expect(await files.find('video-score-999')).toBeUndefined()
    // the joined files: every piece, the shard's descriptions, tags and names
    const all = await files.catalog({ shards: true })
    expect(all.pieces).toHaveLength(listed + 2)
    expect(all.styles).toEqual(main.styles)
    const search = await files.search({ shards: true })
    expect(search.descriptions['video-score-002']).toBe('Credits roll.')
    expect(search.descriptions['lofi-01']).toBeTruthy()
    expect(search.tags?.['video-score-001']).toEqual(['trailer'])
    const names = await files.names('fr', all.nameLangs, { shards: true })
    expect(names?.pieces['video-score-001']?.[0]).toBe('Ouverture Zéphyrine')
    expect(names?.pieces['lofi-01']).toBeTruthy()
    // the main files alone stay as they are
    expect((await files.catalog()).pieces).toHaveLength(listed)
    expect(await files.piece('video-score-001')).toBe(read(`pieces/${source.id}.gladmusic`))
  })

  it('the agent search covers the shard and tells video scores apart by collection', async () => {
    const { files } = library()
    const only = await queryLibrary(files, 'en', { collection: ['video-score'] })
    expect(only.total).toBe(2)
    for (const piece of only.pieces)
      expect(piece).toMatchObject({ collection: 'video-score', author: 'GPT 6.2 Astra xhigh' })
    const found = await queryLibrary(files, 'fr', { query: 'Zéphyrine' })
    expect(found.pieces[0]).toMatchObject({
      id: 'video-score-001',
      name: 'Ouverture Zéphyrine',
      description: 'Les titres montent.',
      style: 'cinematic',
    })
    const style = await queryLibrary(files, 'en', { style: ['cinematic'], limit: 500 })
    expect(style.pieces.filter((piece) => piece.collection === 'video-score')).toHaveLength(2)
  })
})

describe('video scores in the view', () => {
  async function mount(params = '', shardFails = false) {
    const { files, fetched, shardLoaded } = library(shardFails)
    const onParamsChange = vi.fn()
    const view = render(MusicLibrary, {
      props: {
        lang: 'en',
        files,
        player: new FakePlayer(),
        onOpen: vi.fn(),
        onClose: vi.fn(),
        params,
        onParamsChange,
      },
    })
    await waitFor(() => expect(document.querySelector('.ml-rows')).toBeTruthy())
    return { ...view, onParamsChange, fetched, shardLoaded }
  }
  const rows = () => [...document.querySelectorAll<HTMLElement>('.ml-rows > li')]
  const names = () => rows().map((row) => row.querySelector('.ml-name-text')!.textContent)
  const entry = (label: string) =>
    [...document.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) =>
      a.textContent?.trim().startsWith(label),
    )!
  const count = (label: string) => entry(label).querySelector('.ml-n')!.textContent

  it('Video scores is a category of its own, its shard loaded when chosen', async () => {
    const { onParamsChange, shardLoaded } = await mount()
    // after Classical masterpieces, with the count the main catalogue gives
    const labels = [...document.querySelectorAll('nav a')].map((a) => a.textContent?.trim())
    const at = labels.findIndex((label) => label?.startsWith('Video scores'))
    expect(labels[at - 1]).not.toMatch(/^(Background|Genres|Games|World)/)
    expect(labels.slice(at + 1).some((label) => label?.startsWith('Background'))).toBe(true)
    expect(count('Video scores')).toBe('2')
    expect(entry('Video scores').getAttribute('href')).toBe('#/music-lib?style=video-score')
    expect(shardLoaded()).toBe(false)
    await fireEvent.click(entry('Video scores'))
    await waitFor(() => expect(names()).toEqual(['Zephyrine Opening', 'Zephyrine Finale']))
    expect(shardLoaded()).toBe(true)
    expect(onParamsChange).toHaveBeenLastCalledWith('style=video-score')
    expect(rows()[0]!.querySelector('.ml-col-style')!.textContent).toBe('Cinematic')
  })

  it('browsing leaves video scores to their category; a search finds them with the category in the style', async () => {
    await mount('style=video-score')
    await waitFor(() => expect(rows()).toHaveLength(2))
    await fireEvent.click(entry('All music'))
    await waitFor(() => expect(rows()).toHaveLength(60))
    expect(count('All music')).toBe(listed.toLocaleString('en'))
    expect(count('Cinematic')).toBe(
      String(main.pieces.filter((piece) => piece.style === 'cinematic').length),
    )
    expect(count('Video scores')).toBe('2')
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: 'Zephyrine' },
    })
    await waitFor(() => expect(names()).toEqual(['Zephyrine Opening', 'Zephyrine Finale']))
    expect(rows()[0]!.querySelector('.ml-col-style')!.textContent).toBe('Video scores › Cinematic')
    expect(count('All music')).toBe('2')
  })

  it('a shard that cannot be read leaves the main library searchable', async () => {
    const { fetched } = await mount('', true)
    await fireEvent.input(document.querySelector('input[type=search]')!, {
      target: { value: source.name },
    })
    await waitFor(() => expect(names()).toContain(source.name))
    expect(names()).not.toContain('Zephyrine Opening')
    // its descriptions and tags still load for the search
    await waitFor(() => expect(fetched).toContain('search.json'))
  })
})
