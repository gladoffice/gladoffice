// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { Template, TemplateMeta } from '../types'

const template: Template = {
  id: 'poster-link',
  name: 'Linked poster',
  category: 'poster',
  tags: [],
  width: 100,
  height: 100,
  palette: ['#000', '#fff'],
  pages: [{ id: 'p', background: '#fff', elements: [] }],
}
const meta = template as TemplateMeta

beforeAll(() => {
  // jsdom has no ResizeObserver
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
})
afterEach(cleanup)

const { default: TemplateLinkPreview } = await import('./TemplateLinkPreview.svelte')

describe('TemplateLinkPreview', () => {
  it('Use this template opens once on a double click, and again after the host is done', async () => {
    const library: TemplateLibrary = {
      index: [meta],
      loadCategory: async () => [meta],
      load: vi.fn(async () => template),
    }
    let release = () => {}
    const onOpen = vi.fn(() => new Promise<void>((r) => (release = r)))
    render(TemplateLinkPreview, { meta, library, onOpen, onClose: vi.fn() })
    expect(screen.getByRole('dialog', { name: 'Linked poster' })).toBeTruthy()
    const use = screen.getByRole('button', { name: 'Use this template' })
    // the template loads first
    await waitFor(() => expect(use.hasAttribute('disabled')).toBe(false))
    await fireEvent.click(use)
    await fireEvent.click(use)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith(meta)
    release()
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Use this template' }).hasAttribute('disabled'),
      ).toBe(false),
    )
    await fireEvent.click(screen.getByRole('button', { name: 'Use this template' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('a template that fails to load can still be opened, to say it could not open', async () => {
    const missing = { ...meta, id: 'poster-missing' }
    const library: TemplateLibrary = {
      index: [missing],
      loadCategory: async () => [missing],
      load: vi.fn(async () => {
        throw new Error('HTTP 404')
      }),
    }
    const onOpen = vi.fn(async () => {})
    const { container } = render(TemplateLinkPreview, {
      meta: missing,
      library,
      onOpen,
      onClose: vi.fn(),
    })
    const use = screen.getByRole('button', { name: 'Use this template' })
    await waitFor(() => expect(use.hasAttribute('disabled')).toBe(false))
    // nothing is loading any more
    expect(container.querySelector('.animate-spin')).toBeNull()
    await fireEvent.click(use)
    expect(onOpen).toHaveBeenCalledWith(missing)
  })
})
