// SPDX-License-Identifier: Apache-2.0
// The model library browser (docs/spec/scene3d.md, Model library) over a stand-in catalogue
// and a stand-in for fetch: search, filters with counts, pages of 60, keys, adding with
// progress, errors, and the files not published yet.
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SvelteMap } from 'svelte/reactivity'
import {
  localise,
  MODEL_CATEGORIES,
  modelUrl,
  type ModelCatalogue,
  type ModelEntry,
} from '@gladoffice/model-library'
import { libraryStrings, openLibrary, openLibraryBrowser } from '../src/library/browser'

function entry(i: number): ModelEntry {
  const id = `kenney-test-model-${String(i).padStart(3, '0')}`
  const chair = i % 10 === 0
  return {
    id,
    name: chair ? `Chair ${i}` : `Thing ${i}`,
    tags: i % 3 === 0 ? ['wooden'] : ['metal'],
    category: chair ? 'furniture' : i % 2 ? 'props' : 'food',
    source: i < 120 ? 'kenney' : 'polyhaven',
    pack: i < 120 ? 'kenney-test' : 'polyhaven',
    sourceId: id,
    sourceUrl: 'https://kenney.nl/assets/test',
    author: 'Kenney',
    licence: 'CC0-1.0',
    file: `models/${id}.glb`,
    bytes: 1000,
    triangles: 1234,
    size: [0.5, 1.25, 0.75],
    thumb: `thumbs/${id}.webp`,
  }
}

const catalogue: ModelCatalogue = {
  version: 1,
  categories: [...MODEL_CATEGORIES],
  packs: [
    {
      id: 'kenney-test',
      name: 'Test Kit',
      source: 'kenney',
      url: 'https://kenney.nl/assets/test',
      licence: 'CC0-1.0',
      licenceFile: 'licences/kenney-test.txt',
      downloaded: '2026-11-12',
    },
    {
      id: 'polyhaven',
      name: 'Poly Haven',
      source: 'polyhaven',
      url: 'https://polyhaven.com/models',
      licence: 'CC0-1.0',
      licenceFile: 'licences/polyhaven.txt',
      downloaded: '2026-11-12',
    },
  ],
  models: Array.from({ length: 150 }, (_, i) => entry(i)),
}

/** a fetch that serves the library's files, in two chunks for a GLB */
function server({ available = true, fail = false } = {}) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    if (!available) return new Response(null, { status: 404 })
    if (init?.method === 'HEAD') return new Response(null, { status: 200 })
    if (fail) return new Response(null, { status: 500 })
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(400).fill(1))
        controller.enqueue(new Uint8Array(600).fill(2))
        controller.close()
      },
    })
    void url
    return new Response(body, { status: 200, headers: { 'content-length': '1000' } })
  })
}

async function settle() {
  for (let i = 0; i < 10; i++) {
    await tick()
    await new Promise((done) => setTimeout(done, 0))
  }
  flushSync()
}

type OnPick = (entry: ModelEntry, bytes: Uint8Array) => void | Promise<void>

async function setup(
  options: { available?: boolean; fail?: boolean; onPick?: () => void | Promise<void> } = {},
) {
  const target = document.createElement('div')
  document.body.append(target)
  const fetcher = server(options)
  const onPick = vi.fn<OnPick>(options.onPick ?? (() => {}))
  const onClose = vi.fn()
  const browser = openLibraryBrowser({
    target,
    strings: libraryStrings,
    lang: 'en',
    load: async () => catalogue,
    fetcher,
    onPick,
    onClose,
  })
  await settle()
  const $ = <T extends HTMLElement>(selector: string) => target.querySelector<T>(selector)
  const items = () => [...target.querySelectorAll<HTMLElement>('[data-library-item]')]
  // the shared Select: open its list, pick the row, as the user does
  const rows = (selector: string) => {
    const trigger = $<HTMLButtonElement>(selector)!
    trigger.click()
    flushSync()
    return [...trigger.closest('.menu-select')!.querySelectorAll<HTMLElement>('[role="option"]')]
  }
  const choose = async (selector: string, value: string) => {
    rows(selector)
      .find((row) => row.dataset.value === value)!
      .click()
    await settle()
  }
  const type = async (value: string) => {
    const box = $<HTMLInputElement>('[data-library-search]')!
    box.value = value
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
  /** the labels the list offers (it closes again) */
  const optionTexts = (selector: string) => {
    const texts = rows(selector).map((row) => row.textContent!.trim())
    $<HTMLButtonElement>(selector)!.click()
    flushSync()
    return texts
  }
  return { target, fetcher, onPick, onClose, browser, $, items, choose, type, optionTexts }
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('model library browser', () => {
  it("Escape closes it, but not an input method's Escape in the search", async () => {
    const { $, onClose } = await setup()
    const press = (init: KeyboardEventInit) =>
      $('[data-library-search]')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, ...init }),
      )
    press({ keyCode: 229 })
    expect(onClose).not.toHaveBeenCalled()
    press({})
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('searches by name and tag and filters by category and source with counts', async () => {
    const { items, choose, type, optionTexts, $ } = await setup()
    expect(document.activeElement).toBe($('[data-library-search]'))
    expect(optionTexts('[data-library-category]').slice(0, 3)).toEqual([
      'All (150)',
      'Furniture (15)',
      'Office (0)',
    ])
    expect(optionTexts('[data-library-source]')).toEqual([
      'All (150)',
      'GladOffice (0)',
      'Kenney (120)',
      'Poly Haven (30)',
    ])
    // name
    await type('chair')
    expect(items()).toHaveLength(15)
    expect(optionTexts('[data-library-source]')).toEqual([
      'All (15)',
      'GladOffice (0)',
      'Kenney (12)',
      'Poly Haven (3)',
    ])
    // name and tag together
    await type('chair wooden')
    expect(items().map((item) => item.textContent?.trim())).toEqual([
      'Chair 0',
      'Chair 30',
      'Chair 60',
      'Chair 90',
      'Chair 120',
    ])
    await choose('[data-library-source]', 'polyhaven')
    expect(items().map((item) => item.dataset.libraryItem)).toEqual(['kenney-test-model-120'])
    expect(optionTexts('[data-library-category]')[0]).toBe('All (1)')
    await type('')
    await choose('[data-library-source]', '')
    await choose('[data-library-category]', 'food')
    expect(items()).toHaveLength(60)
    expect(optionTexts('[data-library-category]')).toContain('Food (60)')
    expect(optionTexts('[data-library-source]')).toEqual([
      'All (60)',
      'GladOffice (0)',
      'Kenney (48)',
      'Poly Haven (12)',
    ])
    await type('nothing like it')
    expect($('[data-library-empty]')?.textContent).toBe('No models match')
  })

  it('the library browser shows names in the interface language', async () => {
    const target = document.createElement('div')
    document.body.append(target)
    const names: Record<string, Record<string, string>> = {
      fr: { 'kenney-test-model-000': 'Chaise 0', 'kenney-test-model-001': 'Objet 1' },
      de: { 'kenney-test-model-000': 'Stuhl 0' },
    }
    const load = vi.fn(async (lang: string) =>
      names[lang]
        ? localise(catalogue, { names: names[lang]!, tags: { wooden: 'en bois' } })
        : catalogue,
    )
    // the host's language, reactive like the editor's state
    const state = new SvelteMap([['lang', 'fr']])
    openLibraryBrowser({
      target,
      strings: libraryStrings,
      get lang() {
        return state.get('lang')!
      },
      load,
      fetcher: server(),
      onPick: () => {},
      onClose: () => {},
    })
    await settle()
    const items = () => [...target.querySelectorAll<HTMLElement>('[data-library-item]')]
    expect(load).toHaveBeenCalledWith('fr')
    expect(items()[0]!.textContent?.trim()).toBe('Chaise 0')
    expect(items()[1]!.title.split('\n')[0]).toBe('Objet 1')
    // a name without a translation stays English
    expect(items()[2]!.textContent?.trim()).toBe('Thing 2')
    // search by the localised name and tag, and by the English name
    const type = async (value: string) => {
      const box = target.querySelector<HTMLInputElement>('[data-library-search]')!
      box.value = value
      box.dispatchEvent(new Event('input', { bubbles: true }))
      await settle()
    }
    await type('chaise')
    expect(items().map((item) => item.dataset.libraryItem)).toEqual(['kenney-test-model-000'])
    await type('chair 0')
    expect(items().map((item) => item.dataset.libraryItem)).toEqual(['kenney-test-model-000'])
    await type('bois')
    expect(items()).toHaveLength(50)
    // a live language switch loads the names again
    await type('')
    state.set('lang', 'de')
    await settle()
    expect(load).toHaveBeenLastCalledWith('de')
    expect(items()[0]!.textContent?.trim()).toBe('Stuhl 0')
    expect(items()[1]!.textContent?.trim()).toBe('Thing 1')
  })

  it('shows 60 models and more as it scrolls, each with its source, CC0, triangles and size', async () => {
    const { items, $ } = await setup()
    expect(items()).toHaveLength(60)
    const tile = items()[1]!
    expect(tile.title).toBe('Thing 1\nKenney · CC0 · 1,234 triangles · 0.5 × 1.25 × 0.75 m')
    expect(tile.querySelector('img')!.getAttribute('src')).toMatch(
      /thumbs\/kenney-test-model-001\.webp$/,
    )
    expect(tile.querySelector('img')!.getAttribute('loading')).toBe('lazy')
    const grid = $('[data-library-grid]')!
    Object.defineProperty(grid, 'scrollHeight', { value: 2000, configurable: true })
    Object.defineProperty(grid, 'clientHeight', { value: 500, configurable: true })
    grid.scrollTop = 1400
    grid.dispatchEvent(new Event('scroll'))
    await settle()
    expect(items()).toHaveLength(120)
    grid.dispatchEvent(new Event('scroll'))
    await settle()
    expect(items()).toHaveLength(150)
  })

  it('arrow keys move through the grid and Enter adds the model', async () => {
    const { items, $, onPick, onClose } = await setup()
    const grid = $('[data-library-grid]')!
    const key = async (name: string) => {
      ;(document.activeElement ?? grid).dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
      )
      await settle()
    }
    expect(items()[0]!.tabIndex).toBe(0)
    expect(items()[1]!.tabIndex).toBe(-1)
    items()[0]!.focus()
    await key('ArrowRight')
    await key('ArrowRight')
    expect(document.activeElement).toBe(items()[2])
    await key('ArrowLeft')
    expect(document.activeElement).toBe(items()[1])
    // End reaches the last model, past the first page
    await key('End')
    expect(items()).toHaveLength(150)
    expect(document.activeElement?.getAttribute('data-library-item')).toBe('kenney-test-model-149')
    await key('Home')
    await key('ArrowRight')
    await key('Enter')
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick.mock.calls[0]![0].id).toBe('kenney-test-model-001')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a click fetches the model from our own host with its progress, and says when it fails', async () => {
    let release = () => {}
    const picked = new Promise<void>((done) => (release = done))
    const { items, fetcher, onPick, onClose, $ } = await setup({ onPick: () => picked })
    items()[3]!.click()
    await settle()
    const [url] = fetcher.mock.calls.at(-1)!
    expect(String(url)).toBe(modelUrl(catalogue.models[3]!))
    const [entry, bytes] = onPick.mock.calls[0]!
    expect(entry.id).toBe('kenney-test-model-003')
    expect(bytes).toHaveLength(1000)
    expect(bytes[0]).toBe(1)
    expect(bytes[999]).toBe(2)
    expect($('[data-library-status]')!.textContent).toContain('Adding Thing 3… 100%')
    expect(onClose).not.toHaveBeenCalled()
    release()
    await settle()
    expect(onClose).toHaveBeenCalledTimes(1)

    document.body.replaceChildren()
    const failing = await setup({ fail: true })
    failing.items()[0]!.click()
    await settle()
    expect(failing.onPick).not.toHaveBeenCalled()
    expect(failing.onClose).not.toHaveBeenCalled()
    expect(failing.$('[role="alert"]')?.textContent).toBe('Chair 0 could not be added.')
    expect(failing.items()[0]!.hasAttribute('disabled')).toBe(false)
  })

  it('says plainly that the library is not available when its files are not published', async () => {
    const { items, $, onClose } = await setup({ available: false })
    expect(items()).toHaveLength(0)
    expect($('[data-library-state="unavailable"]')?.textContent?.trim()).toBe(
      'The model library is not available here: its files have not been published yet.',
    )
    expect($<HTMLInputElement>('[data-library-search]')!.disabled).toBe(true)
    $('[data-library-close]')!.click()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Model library… adds the chosen model through the host and selects it', async () => {
    const editor = document.createElement('div')
    editor.className = 's3-editor'
    document.body.append(editor)
    const ops: unknown[] = []
    const select = vi.fn()
    const host = {
      doc: {
        addAsset: vi.fn(async () => 'a1'),
        apply: vi.fn(async (batch: unknown[]) => void ops.push(...batch)),
        describe: () => [],
      },
      view: null,
      strings: { ...libraryStrings, libraryTitle: 'Modellbibliothek' },
      lang: 'de',
      idle: async () => {},
      mintId: () => 'n9',
      t: () => 'Hinzufügen',
      select,
    }
    const fetcher = server()
    vi.stubGlobal('fetch', fetcher)
    try {
      openLibrary(host, { at: () => [1, 0, 2] })
      // the browser loads the real catalogue: wait for the probe
      await vi.waitFor(() => expect(editor.querySelector('[data-library-item]')).not.toBeNull())
      expect(editor.querySelector('h2')!.textContent).toBe('Modellbibliothek')
      editor.querySelector<HTMLElement>('[data-library-item]')!.click()
      await vi.waitFor(() => expect(select).toHaveBeenCalledWith(['n9']))
      expect(host.doc.apply).toHaveBeenCalledTimes(1)
      expect(ops).toEqual([
        {
          op: 'add',
          id: 'n9',
          node: { kind: 'model', asset: 'a1', name: expect.any(String), position: [1, 0, 2] },
        },
      ])
      expect(editor.querySelector('[data-library]')).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
