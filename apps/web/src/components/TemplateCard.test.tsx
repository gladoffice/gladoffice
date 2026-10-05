import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../i18n/dict'

const template = {
  id: 'poster-t',
  name: 'T',
  category: 'poster',
  tags: ['a'],
  width: 100,
  height: 100,
  palette: ['#000', '#fff'],
  pages: [{ id: 'p', background: '#fff', elements: [] }],
}
const saveDoc = vi.fn(async () => undefined)
vi.mock('@artboard/templates', async (orig) => ({
  ...(await orig<object>()),
  loadTemplate: vi.fn(async () => template),
}))
vi.mock('../lib/docs', () => ({
  saveDoc: (...a: unknown[]) => saveDoc(...(a as [])),
  docFromTemplate: () => ({ id: 'doc-1' }),
}))
vi.mock('./TemplatePreview', () => ({ TemplatePreview: () => <div>PREVIEW-DIALOG</div> }))

beforeAll(() => {
  // jsdom has no IntersectionObserver / ResizeObserver
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  } as never
})
afterEach(() => {
  cleanup()
  saveDoc.mockClear()
})

const { TemplateCard } = await import('./TemplateCard')

function renderCard() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<TemplateCard meta={template as never} />} />
        <Route path="/editor/:id" element={<div>EDITOR</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('TemplateCard', () => {
  it('opens the editor when the card is clicked', async () => {
    renderCard()
    await userEvent.click(screen.getByTestId('template-card'))
    expect(await screen.findByText('EDITOR')).toBeTruthy()
    expect(saveDoc).toHaveBeenCalledTimes(1)
  })

  it('opens the editor from the keyboard', async () => {
    renderCard()
    screen.getByTestId('template-card').focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByText('EDITOR')).toBeTruthy()
  })

  it('previews without opening the editor', async () => {
    renderCard()
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('PREVIEW-DIALOG')).toBeTruthy()
    expect(screen.queryByText('EDITOR')).toBeNull()
    expect(saveDoc).not.toHaveBeenCalled()
  })

  it('creates one design on a double click', async () => {
    renderCard()
    await userEvent.dblClick(screen.getByTestId('template-card'))
    await screen.findByText('EDITOR')
    expect(saveDoc).toHaveBeenCalledTimes(1)
  })
})
