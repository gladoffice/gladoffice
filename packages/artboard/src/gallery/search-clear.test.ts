// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The gallery search box's Clear (✕) empties the search and its address parameter
// (docs/spec/shell.md, Home › Templates).
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'

vi.mock('./TemplateCard.svelte', async () => await import('./test/CardStub.svelte'))

beforeAll(() => {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollTo = () => {}
})
afterEach(cleanup)

const { default: GalleryHost } = await import('./test/GalleryHost.svelte')
const { GALLERY_DEFAULTS } = await import('./galleryUrl')

const meta = (id: string): TemplateMeta => ({
  id,
  name: id,
  category: 'poster',
  tags: [],
  width: 1000,
  height: 1000,
  palette: ['#ffffff'],
})
const index = ['apple', 'banana', 'cherry'].map(meta)
const library: TemplateLibrary = { index, loadCategory: async () => index, load: vi.fn() }
const count = () => screen.getByTestId('template-count').textContent!.trim()
const address = () => screen.getByTestId('address').textContent

it('the search Clear button empties the search and shows every template again', async () => {
  render(GalleryHost, { library, onPreview: vi.fn(), filters: GALLERY_DEFAULTS })
  await waitFor(() => expect(count()).toBe('3 templates'))
  const input = document.querySelector<HTMLInputElement>('[data-gallery-search]')!
  // no Clear while the box is empty
  expect(document.querySelector('[data-command="gallery.Clear"]')).toBeNull()
  await fireEvent.input(input, { target: { value: 'cherry' } })
  expect(address()).toBe('q=cherry')
  const clear = document.querySelector<HTMLButtonElement>('[data-command="gallery.Clear"]')!
  expect(clear.title).toBe('Clear')
  await fireEvent.click(clear)
  expect(address()).toBe('')
  expect(input.value).toBe('')
  expect(document.querySelector('[data-command="gallery.Clear"]')).toBeNull()
  await waitFor(() => expect(count()).toBe('3 templates'))
})
