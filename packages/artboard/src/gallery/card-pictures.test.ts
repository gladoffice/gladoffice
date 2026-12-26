// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/architecture.md, Card pictures
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { Page, Template, TemplateMeta } from '../types'
import { createImage } from '../utils/factory'

it('only the picture that fails falls back to the full one', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private report: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.report([{ isIntersecting: true }])
      }
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private report: (entries: object[]) => void) {}
      observe(target: Element) {
        queueMicrotask(() => this.report([{ target, contentRect: { width: 100, height: 100 } }]))
      }
      unobserve() {}
      disconnect() {}
    },
  )
  const { default: TemplateCard } = await import('./TemplateCard.svelte')
  // the card loads its renderer lazily: here before it, so that no wait depends on the import
  await import('../components/canvas/PageThumbnail.svelte')
  const page = (urls: string[]): Page => ({
    id: 'p',
    background: '#fff',
    elements: urls.map((src, i) => ({ ...createImage({ src }), id: `i${i}` })),
  })
  const size = { width: 100, height: 100, palette: [], tags: [] }
  const template: Template = {
    ...{ id: 'poster-t', name: 'T', category: 'poster', ...size },
    pages: [page(['http://full/a', 'http://full/b'])],
  }
  const meta = template as TemplateMeta
  const library: TemplateLibrary = {
    index: [meta],
    loadCategory: async () => [meta],
    load: async () => template,
    cardPage: (_, failed = []) =>
      page(
        ['a', 'b'].map((name) =>
          failed.includes(`http://small/${name}`) ? `http://full/${name}` : `http://small/${name}`,
        ),
      ),
  }
  const { container } = render(TemplateCard, { meta, library, onPreview: vi.fn() })
  const pictures = () => [...container.querySelectorAll<HTMLImageElement>('.live img')]
  const urls = () => pictures().map((img) => img.src)
  await waitFor(() => expect(urls()).toEqual(['http://small/a', 'http://small/b']))
  const [cover, later] = pictures()
  await fireEvent.error(later!)
  expect(urls()).toEqual(['http://small/a', 'http://full/b'])
  // the cover already drawn keeps its element
  expect(pictures()[0]).toBe(cover)
})
