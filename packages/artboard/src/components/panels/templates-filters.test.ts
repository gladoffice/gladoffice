// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Templates panel's size filters and its retry after a failed load (docs/spec/editors.md,
// Templates), through the mounted editor: the tiles shown are the ones the filter keeps.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { DocKind, Template } from '../../types'
import { createDocument, createText } from '../../utils/factory'

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

const template = (name: string, category: string, width: number, height: number): Template => ({
  id: name.toLowerCase().replace(/\s+/g, '-'),
  name,
  category,
  tags: [],
  width,
  height,
  palette: ['#ffffff'],
  pages: [
    {
      id: `${name}-page`,
      background: '#ffffff',
      elements: [createText({ text: name, x: 40, y: 40, width: 400 })],
    },
  ],
})

async function open(
  kind: DocKind,
  size: [number, number],
  catalog: Template[],
  loadCategory: (category: string) => Promise<Template[]> = async (c) =>
    catalog.filter((m) => m.category === c),
) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: {
      settings: { get: async (_: string, fallback: unknown) => fallback, set: async () => {} },
    },
    lang: 'en',
    blank: { width: size[0], height: size[1], kind },
    templates: {
      index: catalog,
      loadCategory,
      load: async (id: string) => catalog.find((m) => m.id === id)!,
    },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  editor.loadDoc({ ...createDocument({ width: size[0], height: size[1] }), kind })
  editor.activePanel = 'templates'
  flushSync()
  await tick()
  /** controls by their coverage id (docs/testing/coverage.md) */
  const all = (id: string) => [
    ...host.querySelectorAll<HTMLButtonElement>(`[data-command="${id}"]`),
  ]
  const button = (id: string) => all(id)[0]
  /** the names on the tiles shown */
  const tiles = () => {
    const shown = all('panel.templates.apply').map((b) => b.textContent ?? '')
    return catalog.filter((m) => shown.some((t) => t.includes(m.name))).map((m) => m.name)
  }
  return { host, button, all, tiles }
}

const deckCatalog = [
  template('Wide one', 'presentation', 1920, 1080),
  template('Wide two', 'presentation', 1920, 1080),
  template('Square deck', 'presentation', 1024, 768),
]

it("a deck's size dropdown shows one size's templates, and All sizes every one", async () => {
  const { host, tiles } = await open('deck', [1920, 1080], deckCatalog)
  await vi.waitFor(() => expect(tiles()).toHaveLength(3))
  const select = host.querySelector<HTMLSelectElement>(
    'select[data-command="panel.templates.Size"]',
  )!
  expect(select.value).toBe('all')
  // one option a size: each keeps that size's templates alone
  const sizes = [...select.options].map((o) => o.value).filter((v) => v !== 'all')
  expect(sizes).toHaveLength(2)
  const shown: string[][] = []
  for (const size of sizes) {
    select.value = size
    select.dispatchEvent(new Event('change'))
    flushSync()
    await vi.waitFor(() => expect(tiles().length).toBeLessThan(3))
    shown.push(tiles())
  }
  expect(shown.sort((a, b) => a.length - b.length)).toEqual([
    ['Square deck'],
    ['Wide one', 'Wide two'],
  ])
  select.value = 'all'
  select.dispatchEvent(new Event('change'))
  flushSync()
  await vi.waitFor(() => expect(tiles()).toEqual(['Wide one', 'Wide two', 'Square deck']))
})

it("a design's Size menu keeps the templates of the size chosen", async () => {
  // twelve stories (a common size, offered on its own) and two square posters
  const catalog = [
    ...Array.from({ length: 12 }, (_, i) => template(`Story ${i + 1}`, 'social', 1080, 1920)),
    template('Square A', 'social', 1080, 1080),
    template('Square B', 'social', 1080, 1080),
  ]
  const { host, tiles } = await open('design', [1080, 1080], catalog)
  const select = await vi.waitFor(() => {
    const found = host.querySelector<HTMLSelectElement>(
      'select[data-command="panel.templates.Size"]',
    )
    expect(found).not.toBeNull()
    return found!
  })
  // This size first: the squares
  await vi.waitFor(() => expect(tiles()).toEqual(['Square A', 'Square B']))
  expect([...select.options].map((o) => o.textContent?.trim())).toEqual([
    'This size (2)',
    'All sizes',
    '1080×1920 (12)',
  ])
  const choose = async (value: string) => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    await tick()
  }
  await choose('1080×1920')
  await vi.waitFor(() => expect(tiles()).toHaveLength(12))
  expect(tiles().every((name) => name.startsWith('Story'))).toBe(true)
  await choose('all')
  await vi.waitFor(() => expect(tiles()).toHaveLength(14))
})

/** the names on the tiles, in the order shown */
const shownNames = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-command="panel.templates.apply"] .name')].map(
    (n) => n.textContent?.trim() ?? '',
  )

// owner decision, 2026-12-05 (docs/spec/editors/design.md, Templates panel)
it("the Design panel's All view filters by size before it takes the categories in turn", async () => {
  // the library's ranked order: a wide poster first, then two portrait posters and a flyer
  const catalog = [
    template('Wide poster', 'poster', 1920, 1080),
    template('Poster A', 'poster', 1080, 1350),
    template('Poster B', 'poster', 1080, 1350),
    template('Flyer', 'flyer', 1080, 1350),
  ]
  const { host } = await open('design', [1080, 1350], catalog)
  // All categories, This size: the portrait ones, posters and flyers in turn
  await vi.waitFor(() => expect(shownNames(host)).toEqual(['Poster A', 'Flyer', 'Poster B']))
})

it("the Design panel's All view shows every template once across its pages", async () => {
  // an IntersectionObserver that reports only when the test scrolls to the list's end
  const observed = new Map<Element, (entries: { isIntersecting: boolean }[]) => void>()
  globalThis.IntersectionObserver = class {
    constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
    observe(node: Element) {
      observed.set(node, this.callback)
    }
    unobserve(node: Element) {
      observed.delete(node)
    }
    disconnect() {}
  } as never
  try {
    const named = (prefix: string, count: number, category: string) =>
      Array.from({ length: count }, (_, i) =>
        template(`${prefix} ${String(i + 1).padStart(2, '0')}`, category, 1080, 1080),
      )
    const posters = named('Poster', 40, 'poster')
    const flyers = named('Flyer', 30, 'flyer')
    const cards = named('Card', 20, 'card')
    const expected: string[] = []
    for (let i = 0; i < 40; i++)
      for (const list of [posters, flyers, cards]) if (list[i]) expected.push(list[i]!.name)
    const { host } = await open('design', [1080, 1080], [...posters, ...flyers, ...cards])
    // the first page: the first 60 of the interleave
    await vi.waitFor(() => expect(shownNames(host)).toEqual(expected.slice(0, 60)))
    const more = host.querySelector('.more')!
    observed.get(more)!([{ isIntersecting: true }])
    flushSync()
    await vi.waitFor(() => expect(shownNames(host)).toEqual(expected))
    expect(new Set(shownNames(host)).size).toBe(90)
    expect(host.querySelector('.more')).toBeNull()
  } finally {
    delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  }
})

it('a failed template load offers Retry, which loads them again', async () => {
  let calls = 0
  const { host, button, tiles } = await open('deck', [1920, 1080], deckCatalog, async (c) => {
    if (++calls === 1) throw new Error('offline')
    return deckCatalog.filter((m) => m.category === c)
  })
  await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull())
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('Could not load template')
  // the button says what it does
  const retry = button('panel.templates.Retry')!
  expect(retry.textContent?.trim()).toBe('Retry')
  expect(host.querySelector('[role="alert"]')!.contains(retry)).toBe(true)
  retry.click()
  flushSync()
  await vi.waitFor(() => expect(tiles()).toHaveLength(3))
  expect(host.querySelector('[role="alert"]')).toBeNull()
  expect(calls).toBe(2)
})
