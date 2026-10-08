import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/svelte'
import userEvent from '@testing-library/user-event'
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
vi.mock('@gladoffice/templates', async (orig) => ({
  ...(await orig<object>()),
  loadTemplate: vi.fn(async () => template),
}))
vi.mock('../lib/docs', () => ({
  saveDoc: (...a: unknown[]) => saveDoc(...(a as [])),
  docFromTemplate: () => ({ id: 'doc-1' }),
}))
vi.mock('./TemplatePreview.svelte', async () => await import('../test/PreviewStub.svelte'))

beforeAll(() => {
  // jsdom has no IntersectionObserver / ResizeObserver
  globalThis.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(() => {
  cleanup()
  saveDoc.mockClear()
  location.hash = ''
})

const { default: TemplateCard } = await import('./TemplateCard.svelte')

const renderCard = () => render(TemplateCard, { meta: template as never })
/** the card opens a design by routing to the editor */
const editorOpened = () => waitFor(() => expect(location.hash).toBe('#/editor/doc-1'))

describe('TemplateCard', () => {
  it('opens the editor when the card is clicked', async () => {
    renderCard()
    await userEvent.click(screen.getByTestId('template-card'))
    await editorOpened()
    expect(saveDoc).toHaveBeenCalledTimes(1)
  })

  it('opens the editor from the keyboard', async () => {
    renderCard()
    screen.getByTestId('template-card').focus()
    await userEvent.keyboard('{Enter}')
    await editorOpened()
  })

  it('previews without opening the editor', async () => {
    renderCard()
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(screen.getByText('PREVIEW-DIALOG')).toBeTruthy()
    expect(location.hash).not.toContain('/editor/')
    expect(saveDoc).not.toHaveBeenCalled()
  })

  it('creates one design on a double click', async () => {
    renderCard()
    await userEvent.dblClick(screen.getByTestId('template-card'))
    await editorOpened()
    expect(saveDoc).toHaveBeenCalledTimes(1)
  })
})
