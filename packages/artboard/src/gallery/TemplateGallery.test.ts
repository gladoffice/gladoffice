import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
import { TEMPLATE_INDEX } from '@gladoffice/templates'
import '../i18n/dict'

// canvas-heavy children stubbed out — we test the page's search/filter logic
vi.mock('../components/SiteNav.svelte', async () => await import('../test/Empty.svelte'))
vi.mock('../components/SiteFooter.svelte', async () => await import('../test/Empty.svelte'))
vi.mock('../components/TemplateCard.svelte', async () => await import('../test/CardStub.svelte'))

// import after the mocks are registered
const { default: TemplatesPage } = await import('./TemplatesPage.svelte')
const { navigate } = await import('../lib/router.svelte')

afterEach(cleanup)

/** the page at a route: /templates or /templates/:category */
function renderAt(path: string) {
  navigate(path, { replace: true })
  const [, , category] = path.split('/')
  return render(TemplatesPage, { category })
}

const cards = () => screen.queryAllByTestId('card')

/** the grid renders the first page of results; the count shows the total */
const PAGE = 48
const expectResults = (n: number) => {
  expect(screen.getByText(new RegExp(`^${n} templates?$`))).toBeTruthy()
  expect(cards()).toHaveLength(Math.min(n, PAGE))
}

describe('TemplatesPage', () => {
  it('counts the whole catalog and renders only the first page of cards', () => {
    renderAt('/templates')
    expectResults(TEMPLATE_INDEX.length)
  })

  it('filters to a single category from the route', () => {
    renderAt('/templates/logo')
    const expected = TEMPLATE_INDEX.filter((t) => t.category === 'logo').length
    expect(expected).toBeGreaterThan(0)
    expectResults(expected)
    expect(cards().every((c) => c.getAttribute('data-cat') === 'logo')).toBe(true)
  })

  it('search narrows the results', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.type(screen.getByPlaceholderText(/search by name/i), 'resume')
    // the multilingual index loads on first search
    await waitFor(() => expect(screen.getByText(/^\d+ templates?$/)).toBeTruthy(), {
      timeout: 15_000,
    })
    expect(cards().length).toBeGreaterThan(0)
    expect(screen.queryByText(`${TEMPLATE_INDEX.length} templates`)).toBeNull()
  })

  it('shows the empty state when nothing matches', { timeout: 30_000 }, async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.type(screen.getByPlaceholderText(/search by name/i), 'zzzqqxnotarealthing')
    await waitFor(() => expect(screen.getByText(/^\d+ templates?$/)).toBeTruthy(), {
      timeout: 15_000,
    })
    expect(cards()).toHaveLength(0)
    expect(screen.getByText('No templates found')).toBeTruthy()
  })

  it('filters by orientation', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.click(screen.getByRole('button', { name: 'Square' }))
    const squares = TEMPLATE_INDEX.filter((t) => {
      const r = t.width / t.height
      return r >= 0.95 && r <= 1.05
    }).length
    expectResults(squares)
  })

  it('filters by author (model provenance) from the secondary menu', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Made with' }), 'Opus 4.8')
    const opus = TEMPLATE_INDEX.filter((t) => t.author === 'Opus 4.8').length
    expectResults(opus)
    expect(cards().every((c) => c.getAttribute('data-author') === 'Opus 4.8')).toBe(true)
  })

  it('shows designs in the visitor’s language first', () => {
    renderAt('/templates')
    // English UI: the whole first page is English while English designs remain
    expect(cards().every((c) => c.getAttribute('data-lang') === 'en')).toBe(true)
  })

  it('filters by the language a design is written in', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    const select = screen.getByRole('combobox', { name: 'Language of the design' })
    await user.selectOptions(select, 'ja')
    const ja = TEMPLATE_INDEX.filter((t) => t.lang === 'ja').length
    expect(ja).toBeGreaterThan(0)
    expectResults(ja)
    expect(cards().every((c) => c.getAttribute('data-lang') === 'ja')).toBe(true)
  })

  it('can hide templates that need photos', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.click(screen.getByRole('checkbox', { name: 'No photos needed' }))
    const ready = TEMPLATE_INDEX.filter((t) => !t.photos).length
    expectResults(ready)
    expect(cards().every((c) => !Number(c.getAttribute('data-photos')))).toBe(true)
  })

  it('filters by color family', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.click(screen.getByRole('button', { name: 'Blue' }))
    const count = Number(screen.getByText(/^\d+ templates?$/).textContent!.split(' ')[0])
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThan(TEMPLATE_INDEX.length)
  })
})
