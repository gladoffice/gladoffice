// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { TemplateLibrary } from '../components/config'
import type { TemplateMeta } from '../types'

beforeAll(() => {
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
afterEach(cleanup)

const { default: TemplateStrip } = await import('./TemplateStrip.svelte')

const meta = (id: string, category: string): TemplateMeta => ({
  id,
  name: id,
  category,
  tags: [],
  width: 1080,
  height: 1080,
  palette: ['#ffffff'],
})
const items = [meta('a', 'poster'), meta('b', 'flyer'), meta('c', 'resume')]
const library: TemplateLibrary = {
  index: items,
  load: vi.fn(),
  categoryLabel: (id) => ({ poster: 'Poster', flyer: 'Flyer', resume: 'Resume' })[id] ?? id,
}

describe('TemplateStrip', () => {
  it('shows one row of equal-height cards', () => {
    const { container } = render(TemplateStrip, {
      title: 'Templates',
      items,
      library,
      onOpen: vi.fn(),
      layout: 'row',
    })
    const row = container.querySelector('[data-strip-row]')!
    expect(row).not.toBeNull()
    const frames = [...row.querySelectorAll<HTMLElement>('[data-card-frame]')]
    expect(frames).toHaveLength(3)
    expect(new Set(frames.map((frame) => frame.style.height)).size).toBe(1)
  })

  it('category chips open that category', async () => {
    const onCategory = vi.fn()
    render(TemplateStrip, {
      title: 'Templates',
      items,
      library,
      onOpen: vi.fn(),
      layout: 'row',
      chips: ['flyer', 'resume'],
      onCategory,
    })
    await fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    expect(onCategory).toHaveBeenCalledWith('resume')
  })
})
