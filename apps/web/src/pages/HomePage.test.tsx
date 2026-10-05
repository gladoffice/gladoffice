import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { TEMPLATE_CATEGORIES, TEMPLATE_INDEX } from '@artboard/templates'
import '../i18n/dict'

vi.mock('../components/SiteNav', () => ({ SiteNav: () => null, SiteFooter: () => null }))
vi.mock('../components/TemplateCard', () => ({
  TemplateCard: ({ meta }: { meta: { id: string; category: string } }) => (
    <div data-testid="card" data-cat={meta.category}>
      {meta.id}
    </div>
  ),
}))
vi.mock('../lib/docs', async (orig) => ({ ...(await orig<object>()), listDocs: async () => [] }))
const loadSearchResources = vi.fn(async () => ({}))
vi.mock('@artboard/templates', async (orig) => ({
  ...(await orig<object>()),
  loadSearchResources: () => loadSearchResources(),
}))

const { default: HomePage } = await import('./HomePage')
afterEach(cleanup)

const renderHome = () =>
  render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  )

describe('HomePage shelves', () => {
  it('shows presentation, website and mobile-app shelves with only their category', () => {
    renderHome()
    for (const [title, cat, n] of [
      ['Presentations', 'presentation', 4],
      ['Websites', 'website', 3],
      ['Mobile apps', 'mobile-app', 4],
    ] as const) {
      const shelf = screen.getByRole('region', { name: title })
      const cards = within(shelf).getAllByTestId('card')
      expect(cards).toHaveLength(n)
      for (const c of cards) expect(c.dataset.cat).toBe(cat)
      const total = TEMPLATE_INDEX.filter((t) => t.category === cat).length
      expect(
        within(shelf)
          .getByRole('link', { name: new RegExp(`See all ${total}`) })
          .getAttribute('href'),
      ).toBe(`/templates/${cat}`)
    }
  })

  it('shows one template per other category, each labelled with a link to its category', () => {
    renderHome()
    const shelf = screen.getByRole('region', { name: 'More kinds of templates' })
    const cats = within(shelf)
      .getAllByTestId('card')
      .map((c) => c.dataset.cat)
    expect(new Set(cats).size).toBe(cats.length)
    const others = TEMPLATE_CATEGORIES.filter(
      (c) =>
        !['presentation', 'website', 'mobile-app'].includes(c.id) &&
        TEMPLATE_INDEX.some((t) => t.category === c.id),
    ).map((c) => c.id)
    expect([...cats].sort()).toEqual([...others].sort())
    expect(within(shelf).getAllByRole('link').length).toBeGreaterThanOrEqual(cats.length)
  })

  it('lists every category with its template count', () => {
    renderHome()
    const grid = screen.getByRole('region', { name: 'Browse by category' })
    expect(within(grid).getAllByRole('link')).toHaveLength(TEMPLATE_CATEGORIES.length)
    const n = TEMPLATE_INDEX.filter((t) => t.category === 'poster').length
    expect(within(grid).getByRole('link', { name: new RegExp(`Poster.*${n}`) })).toBeTruthy()
  })
})

describe('HomePage search data', () => {
  it('does not download the multilingual search data until the visitor searches', async () => {
    renderHome()
    await new Promise((r) => setTimeout(r, 2000))
    expect(loadSearchResources).not.toHaveBeenCalled()
  })
})
