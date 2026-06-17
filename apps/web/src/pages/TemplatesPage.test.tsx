import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { TEMPLATE_INDEX } from '@artboard/templates'
import '../i18n/dict'

// canvas-heavy children stubbed out — we test the page's search/filter logic
vi.mock('../components/SiteNav', () => ({ SiteNav: () => null, SiteFooter: () => null }))
vi.mock('../components/TemplateCard', () => ({
  TemplateCard: ({ meta }: { meta: { name: string; category: string; author?: string } }) => (
    <div data-testid="card" data-cat={meta.category} data-author={meta.author}>
      {meta.name}
    </div>
  ),
}))

// import after the mocks are registered
const { default: TemplatesPage } = await import('./TemplatesPage')

afterEach(cleanup)

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/templates" element={<TemplatesPage />} />
        <Route path="/templates/:category" element={<TemplatesPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

const cards = () => screen.queryAllByTestId('card')

describe('TemplatesPage', () => {
  it('lists the whole catalog by default', () => {
    renderAt('/templates')
    expect(cards()).toHaveLength(TEMPLATE_INDEX.length)
  })

  it('filters to a single category from the route', () => {
    renderAt('/templates/logo')
    const expected = TEMPLATE_INDEX.filter((t) => t.category === 'logo').length
    expect(expected).toBeGreaterThan(0)
    expect(cards()).toHaveLength(expected)
    expect(cards().every((c) => c.getAttribute('data-cat') === 'logo')).toBe(true)
  })

  it('search narrows the results', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.type(screen.getByPlaceholderText(/search by name/i), 'resume')
    expect(cards().length).toBeGreaterThan(0)
    expect(cards().length).toBeLessThan(TEMPLATE_INDEX.length)
  })

  it('shows the empty state when nothing matches', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.type(screen.getByPlaceholderText(/search by name/i), 'zzzqqxnotarealthing')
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
    expect(cards()).toHaveLength(squares)
  })

  it('filters by author (model provenance)', async () => {
    const user = userEvent.setup()
    renderAt('/templates')
    await user.click(screen.getByRole('button', { name: 'Opus 4.8' }))
    const opus = TEMPLATE_INDEX.filter((t) => t.author === 'Opus 4.8').length
    expect(cards()).toHaveLength(opus)
    expect(cards().every((c) => c.getAttribute('data-author') === 'Opus 4.8')).toBe(true)
  })
})
