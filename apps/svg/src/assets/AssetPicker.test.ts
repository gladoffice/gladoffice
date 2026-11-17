// SPDX-License-Identifier: Apache-2.0
// The SVG assets picker's Style and Category selects (docs/spec/svg-asset-library.md, Import
// into the library): shown only with library assets, filtering together with the search.
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SvgAsset } from '../samples'

const loaded = vi.hoisted(() => ({ assets: [] as SvgAsset[] }))
vi.mock('../samples', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../samples')>()),
  loadSvgAssets: async () => loaded.assets,
}))
const { default: AssetPicker } = await import('./AssetPicker.svelte')

afterEach(() => document.body.replaceChildren())

const asset = (id: string, name: string, patch: Partial<SvgAsset> = {}): SvgAsset => ({
  id,
  name,
  tags: [],
  width: 100,
  height: 100,
  animated: false,
  thumb: `https://x/${id}.webp`,
  url: `https://x/${id}.svg`,
  words: name.toLowerCase(),
  ...patch,
})
const ball = asset('svg-ball', 'Bouncing ball')
const worker = asset('people-worker-flat-cut', 'Office worker', {
  library: true,
  category: 'people',
  style: 'flat-cut',
  rig: 'humanoid-v1',
})
const dog = asset('animals-dog-flat-cut', 'Trotting dog', {
  library: true,
  category: 'animals',
  style: 'flat-cut',
  rig: 'quadruped-v1',
})
const lamp = asset('objects-lamp-mono-line', 'Desk lamp office', {
  library: true,
  category: 'objects',
  style: 'mono-line',
  rig: 'parts',
})

const labels = {
  search: 'Search SVG assets',
  empty: 'None',
  failed: 'Failed',
  loading: 'Loading',
  style: 'Style',
  category: 'Category',
  allStyles: 'All styles',
  allCategories: 'All categories',
  styles: {
    'flat-cut': 'Flat cut-paper',
    'mono-line': 'Mono-line',
    'rounded-cartoon': 'Rounded cartoon',
    'shaded-game': 'Shaded game',
  },
  categories: {
    people: 'People',
    animals: 'Animals',
    objects: 'Objects',
    vehicles: 'Vehicles',
    buildings: 'Buildings',
    nature: 'Nature',
    symbols: 'Symbols',
  },
}

async function picker(assets: SvgAsset[]) {
  loaded.assets = assets
  const view = render(AssetPicker, { props: { lang: 'en', labels, onpick: () => {} } })
  await vi.waitFor(() => expect(view.container.querySelector('[data-svg-asset]')).not.toBeNull())
  const shown = () =>
    [...view.container.querySelectorAll('[data-svg-asset]')].map((tile) =>
      tile.getAttribute('data-svg-asset'),
    )
  return { view, shown }
}

describe('the SVG assets picker', () => {
  it('the style and category selects show only when library assets are present', async () => {
    const samples = await picker([ball])
    expect(samples.view.queryByRole('combobox')).toBeNull()
    document.body.replaceChildren()
    const library = await picker([ball, worker])
    const style = library.view.getByRole('combobox', { name: 'Style' })
    const category = library.view.getByRole('combobox', { name: 'Category' })
    expect([...style.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'All styles',
      'Flat cut-paper',
      'Mono-line',
      'Rounded cartoon',
      'Shaded game',
    ])
    expect([...category.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'All categories',
      'People',
      'Animals',
      'Objects',
      'Vehicles',
      'Buildings',
      'Nature',
      'Symbols',
    ])
  })

  it('the picker filters by style and category together with the search', async () => {
    const { view, shown } = await picker([ball, worker, dog, lamp])
    expect(shown()).toEqual([ball.id, worker.id, dog.id, lamp.id])
    const style = view.getByRole('combobox', { name: 'Style' })
    const category = view.getByRole('combobox', { name: 'Category' })
    const search = view.getByRole('searchbox', { name: 'Search SVG assets' })
    // a style hides the samples, which have none
    await fireEvent.change(style, { target: { value: 'flat-cut' } })
    expect(shown()).toEqual([worker.id, dog.id])
    await fireEvent.change(category, { target: { value: 'animals' } })
    expect(shown()).toEqual([dog.id])
    await fireEvent.change(style, { target: { value: '' } })
    await fireEvent.change(category, { target: { value: '' } })
    await fireEvent.input(search, { target: { value: 'office' } })
    expect(shown()).toEqual([worker.id, lamp.id])
    await fireEvent.change(category, { target: { value: 'objects' } })
    expect(shown()).toEqual([lamp.id])
    await fireEvent.change(style, { target: { value: 'flat-cut' } })
    expect(shown()).toEqual([])
    expect(view.getByText('None')).toBeTruthy()
  })
})
