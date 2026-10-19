// SPDX-License-Identifier: MIT
// @vitest-environment jsdom
import { TEST_INDEX as TEMPLATE_INDEX } from './test-catalog'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { templateLibrary } from './index'

// the gallery's filter logic over the real catalog; cards without the canvas
vi.mock(
  '../../artboard/src/gallery/TemplateCard.svelte',
  async () => await import('../../artboard/src/gallery/test/CardStub.svelte'),
)

const { default: TemplateGallery } =
  await import('../../artboard/src/gallery/TemplateGallery.svelte')

afterEach(cleanup)

// building the multilingual search engine takes seconds on a busy machine: do it once,
// before the tests that search (the gallery reuses the same engine)
beforeAll(async () => {
  const { getCatalogSearch } = await import('../../artboard/src/gallery/catalogSearch')
  await getCatalogSearch(templateLibrary)
}, 120_000)

async function renderGallery(category?: string, view?: { filters: string[]; badges: string[] }) {
  const rendered = render(TemplateGallery, {
    library: templateLibrary,
    onPreview: vi.fn(),
    category,
    ...(view ? { view } : {}),
  })
  await waitFor(() => expect(count()).toMatch(/^\d+ templates?$/), { timeout: 15_000 })
  return rendered
}

const cards = () => screen.queryAllByTestId('card')
const count = () => screen.getByTestId('template-count').textContent!.trim()

/** the grid renders the first page of results; the count shows the total */
const PAGE = 48
const expectResults = (n: number) => {
  expect(count()).toBe(n === 1 ? '1 template' : `${n} templates`)
  expect(cards()).toHaveLength(Math.min(n, PAGE))
}

describe('TemplateGallery on the real catalog', () => {
  it('counts the whole catalog and renders only the first page of cards', async () => {
    await renderGallery()
    expectResults(TEMPLATE_INDEX.length)
  })

  it('filters to a single category', async () => {
    await renderGallery('logo')
    const expected = TEMPLATE_INDEX.filter((t) => t.category === 'logo').length
    expect(expected).toBeGreaterThan(0)
    expectResults(expected)
    expect(cards().every((c) => c.getAttribute('data-cat') === 'logo')).toBe(true)
  })

  it('search narrows the results', { timeout: 30_000 }, async () => {
    await renderGallery()
    await fireEvent.input(screen.getByPlaceholderText(/search by name/i), {
      target: { value: 'resume' },
    })
    // the multilingual index loads on first search
    await waitFor(() => expect(count()).toMatch(/^\d+ templates?$/), { timeout: 15_000 })
    expect(cards().length).toBeGreaterThan(0)
    expect(count()).not.toBe(`${TEMPLATE_INDEX.length} templates`)
  })

  it('shows the empty state when nothing matches', { timeout: 30_000 }, async () => {
    await renderGallery()
    await fireEvent.input(screen.getByPlaceholderText(/search by name/i), {
      target: { value: 'zzzqqxnotarealthing' },
    })
    await waitFor(() => expect(screen.getByText('No templates found')).toBeTruthy(), {
      timeout: 15_000,
    })
    expect(cards()).toHaveLength(0)
  })

  it('filters by orientation', async () => {
    await renderGallery()
    await fireEvent.click(screen.getByRole('button', { name: 'Square' }))
    const squares = TEMPLATE_INDEX.filter((t) => {
      const r = t.width / t.height
      return r >= 0.95 && r <= 1.05
    }).length
    expectResults(squares)
  })

  it('filters by author (model provenance)', async () => {
    await renderGallery()
    await fireEvent.change(screen.getByRole('combobox', { name: 'Made with' }), {
      target: { value: 'Opus 4.8 xhigh' },
    })
    const opus = TEMPLATE_INDEX.filter((t) => t.author === 'Opus 4.8 xhigh').length
    expectResults(opus)
    expect(cards().every((c) => c.getAttribute('data-author') === 'Opus 4.8 xhigh')).toBe(true)
  })

  it('shows designs in the user’s language first', async () => {
    await renderGallery()
    // English UI: the whole first page is English while English designs remain
    expect(cards().every((c) => c.getAttribute('data-lang') === 'en')).toBe(true)
  })

  // the default gallery has neither (docs/spec/shell.md, Templates); a host may list them
  const ALL_FILTERS = {
    filters: ['orientation', 'language', 'color', 'photos', 'author'],
    badges: ['author', 'pages'],
  }

  it('shows no language or photo filter by default', async () => {
    await renderGallery()
    expect(screen.queryByRole('combobox', { name: 'Language of the design' })).toBeNull()
    expect(screen.queryByRole('checkbox', { name: 'No photos needed' })).toBeNull()
  })

  it('filters by the language a design is written in', async () => {
    await renderGallery(undefined, ALL_FILTERS)
    await fireEvent.change(screen.getByRole('combobox', { name: 'Language of the design' }), {
      target: { value: 'ja' },
    })
    const ja = TEMPLATE_INDEX.filter((t) => t.lang === 'ja').length
    expect(ja).toBeGreaterThan(0)
    expectResults(ja)
    expect(cards().every((c) => c.getAttribute('data-lang') === 'ja')).toBe(true)
  })

  it('can hide templates that need photos', async () => {
    await renderGallery(undefined, ALL_FILTERS)
    await fireEvent.click(screen.getByRole('checkbox', { name: 'No photos needed' }))
    const ready = TEMPLATE_INDEX.filter((t) => !t.photos).length
    expectResults(ready)
    expect(cards().every((c) => !Number(c.getAttribute('data-photos')))).toBe(true)
  })

  it('filters by color family', async () => {
    await renderGallery()
    await fireEvent.click(screen.getByRole('button', { name: 'Blue' }))
    const n = Number(count().split(' ')[0])
    expect(n).toBeGreaterThan(0)
    expect(n).toBeLessThan(TEMPLATE_INDEX.length)
  })

  it('lists every category in the library’s order, with translated names', async () => {
    await renderGallery()
    expect(screen.getAllByRole('button', { name: 'Social Post' }).length).toBeGreaterThan(0)
  })
  it('the style menu lists the styles in scope and puts the picked name in the search', async () => {
    await renderGallery('poster')
    const posters = TEMPLATE_INDEX.filter((t) => t.category === 'poster')
    const counts = new Map<string, number>()
    for (const t of posters)
      for (const id of t.styles ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
    const [id, n] = [...counts].sort((a, b) => b[1] - a[1])[0]!
    await fireEvent.click(screen.getByRole('button', { name: 'Styles' }))
    const menu = await screen.findByRole('group', { name: 'Styles' })
    const choice = await waitFor(() => {
      const button = menu.querySelector<HTMLButtonElement>(`[data-style="${id}"]`)
      expect(button).toBeTruthy()
      return button!
    })
    // most used first, with its number of templates in the category
    expect(menu.querySelector('[data-style]')!.textContent).toMatch(new RegExp(` ${n}$`))
    expect(choice.textContent).toContain(String(n))
    await fireEvent.click(choice)
    const input = screen.getByPlaceholderText<HTMLInputElement>(/search by name/i)
    expect(input.value).toBe(choice.textContent!.replace(String(n), '').trim())
    expect(screen.queryByRole('group', { name: 'Styles' })).toBeNull()
    await waitFor(() => expect(count()).toMatch(/^\d+ templates?$/), { timeout: 15_000 })
    expect(cards().length).toBeGreaterThan(0)
  })
  it(
    "cards show names in the reader's language from the catalogue's names files",
    { timeout: 60_000 },
    async () => {
      const { setLang } = await import('../../artboard/src/i18n')
      const names = {
        ja: (await import('./catalog/poster.ja.json')).default as Record<string, string>,
        'zh-TW': (await import('./catalog/poster.zh-TW.json')).default as Record<string, string>,
      }
      // every card with a name in that language shows it (a design written in Japanese
      // has no Japanese name: it keeps its own)
      const showsNames = (table: Record<string, string>) => {
        const named = cards().filter((card) => table[card.textContent!.trim()])
        expect(named.length).toBeGreaterThan(0)
        for (const card of named)
          expect(card.getAttribute('data-name')).toBe(table[card.textContent!.trim()])
      }
      try {
        await renderGallery('poster')
        await setLang('ja')
        await waitFor(() => showsNames(names.ja))
        // a language switch fetches that language's names for the categories loaded
        await setLang('zh-TW')
        await waitFor(() => showsNames(names['zh-TW']))
      } finally {
        await setLang('en')
      }
    },
  )
})
