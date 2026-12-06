// SPDX-License-Identifier: Apache-2.0
// The SVG assets picker in the gallery frame (docs/spec/gallery-frame.md, The SVG assets
// picker): the categories with their counts as its rail, search, a Style select and an
// Animated or rigged toggle on top, the tiles in the gallery's grid.
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { provideSearchLexicon } from '@gladoffice/platform/search-lexicon'
import { pixelTileScale, type SvgAsset } from '../samples'

const loaded = vi.hoisted(() => ({ assets: [] as SvgAsset[], bundles: [] as string[] }))
vi.mock('../samples', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../samples')>()),
  loadSvgAssets: async () => loaded.assets,
  // records the bundles asked for; a library tile's picture names its asset
  loadSvgAssetThumbs: async (assets: SvgAsset[]) => {
    for (const { bundle } of assets) if (bundle) loaded.bundles.push(bundle)
    return Object.fromEntries(
      assets.flatMap((a) => (a.bundle ? [[a.id, `data:image/svg+xml,${a.id}`]] : [])),
    )
  },
}))
const { default: AssetPicker } = await import('./AssetPicker.svelte')

/** the Style select's rows (the shared Select), opened */
async function styleRows(style: HTMLElement): Promise<HTMLElement[]> {
  if (style.getAttribute('aria-expanded') !== 'true') await fireEvent.click(style)
  return [...style.closest('.menu-select')!.querySelectorAll<HTMLElement>('[role="option"]')]
}
/** the Style select's labels, closed again */
async function styleLabels(style: HTMLElement): Promise<string[]> {
  const labels = (await styleRows(style)).map((row) => row.textContent!.trim())
  await fireEvent.click(style)
  return labels
}
/** picks a style as the user does: open the list, click its row */
async function pickStyle(style: HTMLElement, value: string): Promise<void> {
  await fireEvent.click((await styleRows(style)).find((row) => row.dataset.value === value)!)
}

afterEach(() => document.body.replaceChildren())

const asset = (
  id: string,
  name: string,
  category: SvgAsset['category'],
  patch: Partial<SvgAsset> = {},
): SvgAsset => ({
  id,
  name,
  tags: [],
  width: 100,
  height: 100,
  animated: false,
  thumb: `https://x/${id}.webp`,
  url: `https://x/${id}.svg`,
  words: name.toLowerCase(),
  category,
  ...patch,
})
// a sample in French: its words hold the French and the English name and tags
const ball = asset('svg-ball', 'Balle rebondissante', 'objects', {
  tags: ['balle'],
  animated: true,
  words: 'balle rebondissante balle bouncing ball ball',
})
const bell = asset('svg-bell', 'Cloche', 'symbols', {
  tags: ['alerte'],
  words: 'cloche alerte bell alert',
})
const worker = asset('people-worker-flat-cut', 'Office worker', 'people', {
  tags: ['office'],
  words: 'office worker office',
  library: true,
  style: 'flat-cut',
  rig: 'humanoid-v1',
})
const dog = asset('animals-dog-flat-cut', 'Trotting dog', 'animals', {
  library: true,
  style: 'flat-cut',
  rig: 'quadruped-v1',
})
const lamp = asset('objects-lamp-mono-line', 'Desk lamp', 'objects', {
  tags: ['office'],
  words: 'desk lamp office',
  library: true,
  style: 'mono-line',
  rig: 'none',
})

const labels = {
  title: 'SVG assets',
  search: 'Search SVG assets',
  clear: 'Clear search',
  empty: 'None',
  failed: 'Failed',
  loading: 'Loading',
  categoriesTitle: 'Categories',
  all: 'All',
  moving: 'Animated or rigged',
  count: (count: number) => (count === 1 ? '1 asset' : `${count} assets`),
  style: 'Style',
  allStyles: 'All styles',
  styles: {
    'flat-cut': 'Flat cut-paper',
    'mono-line': 'Mono-line',
    'rounded-cartoon': 'Rounded cartoon',
    'shaded-game': 'Shaded game',
    isometric: 'Isometric',
    'hand-drawn': 'Hand-drawn',
    humaaans: 'Humaaans',
    'open-peeps': 'Open Peeps',
    'kenney-toon': 'Kenney Toon',
    'kenney-shape': 'Kenney Shape',
    pixel: 'Pixel art',
  },
  categories: {
    people: 'People',
    animals: 'Animals',
    objects: 'Objects',
    vehicles: 'Vehicles',
    buildings: 'Buildings',
    nature: 'Nature',
    symbols: 'Symbols',
    tiles: 'Tiles',
  },
}
const NAMES = ['All', ...Object.values(labels.categories)]

async function picker(
  assets: SvgAsset[],
  props: {
    compact?: boolean
    onpick?: (asset: SvgAsset) => void
    category?: string
    query?: string
    color?: string
    href?: (category: string | undefined) => string
    onView?: (view: { category?: string; query: string; color?: string }) => void
  } = {},
) {
  loaded.assets = assets
  loaded.bundles = []
  const view = render(AssetPicker, {
    props: { lang: 'en', labels, onpick: () => {}, ...props },
  })
  await vi.waitFor(() => expect(view.container.querySelector('[data-svg-asset]')).not.toBeNull())
  const { container } = view
  const shown = () =>
    [...container.querySelectorAll('[data-svg-asset]')].map((tile) =>
      tile.getAttribute('data-svg-asset'),
    )
  /** the category controls in `scope` (the rail or the chips): name → count */
  const entries = (scope: ParentNode = container) =>
    Object.fromEntries(
      [...scope.querySelectorAll<HTMLElement>('button, a')]
        .map((control) => control.textContent!.replace(/\s+/g, ' ').trim())
        .map((text) => /^(.*\S) (\d+)$/.exec(text))
        .filter((match) => !!match && NAMES.includes(match[1]!))
        .map((match) => [match![1]!, Number(match![2])]),
    )
  const rail = () => container.querySelector('nav')
  /** the first control choosing `name` (the rail's when there is one) */
  const choose = (name: string) =>
    fireEvent.click(
      [...(rail() ?? container).querySelectorAll<HTMLElement>('button, a')].find((control) =>
        control.textContent!.replace(/\s+/g, ' ').trim().startsWith(`${name} `),
      )!,
    )
  const search = () => view.getByPlaceholderText(labels.search) as HTMLInputElement
  return { view, shown, entries, rail, choose, search }
}

describe('the SVG assets picker', () => {
  it('the picker rail lists the categories with their counts', async () => {
    const { view, rail, entries } = await picker([ball, bell, worker, dog, lamp])
    expect(view.getByText('Categories')).toBeTruthy()
    expect(rail()).not.toBeNull()
    // All first, then the eight categories in the library's order, each with its count
    expect(entries(rail()!)).toEqual({
      All: 5,
      People: 1,
      Animals: 1,
      Objects: 2,
      Vehicles: 0,
      Buildings: 0,
      Nature: 0,
      Symbols: 1,
      Tiles: 0,
    })
    expect(Object.keys(entries(rail()!))).toEqual(NAMES)
    expect(view.getByText('5 assets')).toBeTruthy()
  })

  it('choosing a category keeps its assets', async () => {
    const { view, shown, choose, rail } = await picker([ball, bell, worker, dog, lamp])
    await choose('Objects')
    expect(shown()).toEqual([ball.id, lamp.id])
    const current = rail()!.querySelector('[aria-current="page"]')!
    expect(current.textContent).toContain('Objects')
    // the heading is the chosen category's name
    expect(view.getByRole('heading', { level: 1 }).textContent!.trim()).toBe('Objects')
    expect(view.getByText('2 assets')).toBeTruthy()
    await choose('All')
    expect(shown()).toEqual([ball.id, bell.id, worker.id, dog.id, lamp.id])
  })

  it('the style filter and the animated or rigged toggle narrow the grid and the counts', async () => {
    // without a style anywhere there is no Style select
    const samples = await picker([ball, bell])
    expect(samples.view.queryByRole('combobox', { name: 'Style' })).toBeNull()
    document.body.replaceChildren()

    const { view, shown, entries, rail } = await picker([ball, bell, worker, dog, lamp])
    const style = view.getByRole('combobox', { name: 'Style' })
    // only the styles the assets have
    expect(await styleLabels(style)).toEqual(['All styles', 'Flat cut-paper', 'Mono-line'])
    // a style hides the samples, which have none
    await pickStyle(style, 'flat-cut')
    expect(shown()).toEqual([worker.id, dog.id])
    expect(entries(rail()!)).toMatchObject({ All: 2, People: 1, Animals: 1, Objects: 0 })
    await pickStyle(style, '')

    // animated (the ball) or on a rig other than none (the worker and the dog)
    const moving = view.getByRole('checkbox', { name: 'Animated or rigged' })
    await fireEvent.click(moving)
    expect(shown()).toEqual([ball.id, worker.id, dog.id])
    expect(entries(rail()!)).toMatchObject({ All: 3, Objects: 1, Symbols: 0, People: 1 })
    expect(view.getByText('3 assets')).toBeTruthy()
  })

  it('the colour filter keeps the assets of that colour', async () => {
    // the index's colours: one bit per colour name (red 1, … blue 32, … brown 256)
    const red = { ...worker, colours: 1 | 32 }
    const brown = { ...dog, colours: 256 }
    const blue = { ...lamp, colours: 32 }
    const onView = vi.fn()
    const { view, shown, entries, rail } = await picker([ball, red, brown, blue], {
      color: 'blue',
      onView,
    })
    const trigger = () =>
      view.container.querySelector<HTMLElement>(
        '[data-svg-assets-colour] [aria-haspopup="listbox"]',
      )!
    // the host's colour is the first one; a sample, which has no colours, matches none
    expect(shown()).toEqual([red.id, blue.id])
    expect(entries(rail()!)).toMatchObject({ All: 2, People: 1, Objects: 1, Animals: 0 })
    expect(trigger().textContent!.trim()).toBe('Blue')
    // the dropdown: Any color and the twelve colours; a pick is reported
    await fireEvent.click(trigger())
    const options = [...view.container.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(options).toHaveLength(13)
    await fireEvent.click(options.find((o) => o.dataset.value === 'brown')!)
    expect(shown()).toEqual([brown.id])
    expect(onView).toHaveBeenLastCalledWith({ query: '', color: 'brown' })
    expect(trigger().textContent!.trim()).toBe('Brown')
    // Any color shows everything again and leaves the address
    await fireEvent.click(trigger())
    await fireEvent.click(
      view.container.querySelector<HTMLElement>('[role="option"][data-value=""]')!,
    )
    expect(shown()).toEqual([ball.id, red.id, brown.id, blue.id])
    expect(onView).toHaveBeenLastCalledWith({ query: '' })
    // the host's later colour is followed; an unknown one is Any color
    await view.rerender({ color: 'red' })
    expect(shown()).toEqual([red.id])
    await view.rerender({ color: 'nonsense' })
    expect(shown()).toEqual([ball.id, red.id, brown.id, blue.id])
  })

  it('the style select offers only the styles the assets have', async () => {
    const peep = asset('people-hijab-woman-open-peeps', 'Hijab woman', 'people', {
      library: true,
      style: 'open-peeps',
      rig: 'humanoid-v1',
    })
    const { view } = await picker([ball, peep, worker])
    const style = view.getByRole('combobox', { name: 'Style' })
    expect(await styleLabels(style)).toEqual(['All styles', 'Flat cut-paper', 'Open Peeps'])
  })

  it('search matches names and tags in the interface language and English', async () => {
    const { view, shown, entries, rail, search } = await picker([ball, bell, worker, dog, lamp])
    await fireEvent.input(search(), { target: { value: 'balle' } })
    expect(shown()).toEqual([ball.id])
    await fireEvent.input(search(), { target: { value: 'bouncing BALL' } })
    expect(shown()).toEqual([ball.id])
    // a tag, and the counts follow the search
    await fireEvent.input(search(), { target: { value: 'office' } })
    expect(shown()).toEqual([worker.id, lamp.id])
    expect(entries(rail()!)).toMatchObject({ All: 2, People: 1, Objects: 1, Symbols: 0 })
    expect(view.getByText('2 assets')).toBeTruthy()
    // nothing found
    await fireEvent.input(search(), { target: { value: 'zebra' } })
    expect(shown()).toEqual([])
    expect(view.getByText('None')).toBeTruthy()
  })

  it('Enter on a tile picks the asset', async () => {
    const onpick = vi.fn()
    const { view } = await picker([ball, bell], { onpick })
    const tile = view.container.querySelector<HTMLElement>(`[data-svg-asset="${bell.id}"]`)!
    // the name shows, the tags are in the tooltip
    expect(tile.textContent).toContain('Cloche')
    expect(tile.getAttribute('title')).toContain('alerte')
    await fireEvent.keyDown(tile, { key: 'Enter' })
    expect(onpick).toHaveBeenCalledTimes(1)
    expect(onpick.mock.calls[0]![0].id).toBe(bell.id)
    await fireEvent.click(view.container.querySelector(`[data-svg-asset="${ball.id}"]`)!)
    expect(onpick).toHaveBeenCalledTimes(2)
    expect(onpick.mock.calls[1]![0].id).toBe(ball.id)
  })

  it('the picker loads the bundles of the tiles it shows only', async () => {
    // 70 people in one bundle, then a vehicle in another: the first page is 60 people
    const people = Array.from({ length: 70 }, (_, n) =>
      asset(`people-p${n}-flat-cut`, `Person ${n}`, 'people', {
        thumb: '',
        bundle: 'https://x/bundles/people--flat-cut.json',
        library: true,
        style: 'flat-cut',
      }),
    )
    const bike = asset('vehicles-bike-flat-cut', 'Bike', 'vehicles', {
      thumb: '',
      bundle: 'https://x/bundles/vehicles--flat-cut.json',
      library: true,
      style: 'flat-cut',
    })
    const { view, shown, choose, search } = await picker([ball, ...people, bike])
    expect(shown()).toHaveLength(60)
    const img = (id: string) =>
      view.container.querySelector<HTMLImageElement>(`[data-svg-asset="${id}"] img`)
    // a sample keeps its thumbnail file; a library tile shows its SVG once its bundle loads
    expect(img(ball.id)!.getAttribute('src')).toBe(ball.thumb)
    await vi.waitFor(() =>
      expect(img(people[0]!.id)?.getAttribute('src')).toBe(`data:image/svg+xml,${people[0]!.id}`),
    )
    expect(new Set(loaded.bundles)).toEqual(new Set(['https://x/bundles/people--flat-cut.json']))
    // searching shows the bike: its bundle loads, for its tile alone
    await fireEvent.input(search(), { target: { value: 'bike' } })
    expect(shown()).toEqual([bike.id])
    await vi.waitFor(() => expect(img(bike.id)).not.toBeNull())
    expect(loaded.bundles.at(-1)).toBe('https://x/bundles/vehicles--flat-cut.json')
    expect(loaded.bundles.filter((b) => b.includes('vehicles'))).toHaveLength(1)
    // People: only the one tile without a picture yet is asked for
    await fireEvent.input(search(), { target: { value: '' } })
    const before = loaded.bundles.length
    await choose('People')
    expect(shown()).toHaveLength(60)
    await vi.waitFor(() => expect(img(people[59]!.id)).not.toBeNull())
    expect(loaded.bundles).toHaveLength(before + 1)
  })

  it('the picker finds assets for a word of another language', async () => {
    // the shell's lexicon, here a Chinese word for "dog"
    provideSearchLexicon(async () => ({
      expandQuery: async (query: string) => (query === '狗' ? [{ concepts: ['狗', 'dog'] }] : []),
    }))
    const { shown, search } = await picker([ball, bell, worker, dog, lamp])
    await fireEvent.input(search(), { target: { value: '狗' } })
    await vi.waitFor(() => expect(shown()).toEqual([dog.id]))
  })

  it('the compact picker shows the categories as chips', async () => {
    const { view, shown, entries, rail, choose } = await picker([ball, bell, worker], {
      compact: true,
    })
    expect(rail()).toBeNull()
    const chips = view.container.querySelector('[data-category-chips]')!
    expect(chips).not.toBeNull()
    expect(entries(chips)).toMatchObject({ All: 3, Objects: 1, Symbols: 1, People: 1 })
    await choose('Symbols')
    expect(shown()).toEqual([bell.id])
  })

  it('the picker takes its category and search from its host and reports changes', async () => {
    const onView = vi.fn()
    const { view, shown, search, rail } = await picker([ball, bell, worker, dog, lamp], {
      category: 'objects',
      query: 'office',
      href: (category) => `#/svg-lib${category ? `?category=${category}` : ''}`,
      onView,
    })
    expect(shown()).toEqual([lamp.id])
    expect(search().value).toBe('office')
    // the rail's entries are the host's links
    const links = [...rail()!.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '#/svg-lib',
      ...[
        'people',
        'animals',
        'objects',
        'vehicles',
        'buildings',
        'nature',
        'symbols',
        'tiles',
      ].map((id) => `#/svg-lib?category=${id}`),
    ])
    // the user's changes are reported
    await fireEvent.click(links[1]!)
    expect(onView).toHaveBeenLastCalledWith({ category: 'people', query: 'office' })
    expect(shown()).toEqual([worker.id])
    await fireEvent.input(search(), { target: { value: '' } })
    expect(onView).toHaveBeenLastCalledWith({ category: 'people', query: '' })
    // the host's later changes are followed; an unknown category is All
    await view.rerender({ category: 'symbols', query: 'alert' })
    expect(shown()).toEqual([bell.id])
    expect(search().value).toBe('alert')
    await view.rerender({ category: 'nonsense', query: '' })
    expect(shown()).toEqual([ball.id, bell.id, worker.id, dog.id, lamp.id])
  })

  it('the picker draws a pixel tile at a whole scale', async () => {
    // a 16 × 24 character in a 240 × 180 tile: 15× would not fit the height, 7.5× is not whole
    expect(pixelTileScale({ width: 16, height: 24 }, 240, 180)).toBe(7)
    expect(pixelTileScale({ width: 16, height: 16 }, 240, 180)).toBe(11)
    expect(pixelTileScale({ width: 256, height: 16 }, 240, 180)).toBe(1)
    const size = (name: 'clientWidth' | 'clientHeight', px: number) =>
      vi.spyOn(HTMLElement.prototype, name, 'get').mockImplementation(function (this: HTMLElement) {
        return this.classList.contains('thumb') ? px : 0
      })
    size('clientWidth', 240)
    size('clientHeight', 180)
    const courier = asset('people-pf-courier-pixel', 'Courier', 'people', {
      width: 16,
      height: 24,
      thumb: '',
      bundle: 'https://x/bundles/people--pixel.json',
      library: true,
      style: 'pixel',
      rig: 'frames',
    })
    const { container } = (await picker([courier, lamp])).view
    await vi.waitFor(() => expect(container.querySelector('[data-pixel-tile]')).not.toBeNull())
    const img = container.querySelector<HTMLImageElement>('[data-pixel-tile]')!
    expect([img.style.width, img.style.height]).toEqual(['112px', '168px'])
    expect(img.closest('.thumb')!.classList.contains('pixel')).toBe(true)
    // other library tiles fill their tile as before
    expect(container.querySelectorAll('[data-pixel-tile]')).toHaveLength(1)
    vi.restoreAllMocks()
  })
})
