// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Names first in the gallery itself (docs/spec/editors/design.md, Templates › Names first):
// the query typed into the search box, the first card the gallery shows.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'
import { getCatalogSearch } from './catalogSearch'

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

const rows: TemplateMeta[] = (
  [
    ['deck', 'Lantern Festival Below Deck', ['lantern', 'below', 'lantern', 'below']],
    ['tags', 'Harbour Night', ['lantern', 'below', 'lantern', 'below', 'the']],
    ['exact', 'The Lantern Below', ['story']],
    ['one', 'Lantern Walk', ['lantern', 'below']],
  ] as const
).map(([id, name, tags]) => ({
  id,
  name,
  category: 'presentation',
  tags: [...tags],
  width: 1920,
  height: 1080,
  palette: ['#ffffff'],
}))
const library: TemplateLibrary = {
  index: rows,
  loadCategory: async () => rows,
  loadSearchResources: async () => ({ categoryTerms: { presentation: ['slides'] } }),
  load: vi.fn(),
}

it('"The Lantern Below" typed into the gallery shows its template first', async () => {
  // the search alone ranks the tag matches above the template the query names
  const engine = await getCatalogSearch(library)
  expect(engine.search('The Lantern Below')[0]).not.toBe('exact')
  render(GalleryHost, { library, onPreview: vi.fn(), filters: GALLERY_DEFAULTS })
  await waitFor(() => expect(screen.getAllByTestId('card')).toHaveLength(4))
  const input = document.querySelector<HTMLInputElement>('[data-gallery-search]')!
  await fireEvent.input(input, { target: { value: 'The Lantern Below' } })
  await waitFor(() =>
    expect(screen.getAllByTestId('card')[0]!.dataset.name).toBe('The Lantern Below'),
  )
})
