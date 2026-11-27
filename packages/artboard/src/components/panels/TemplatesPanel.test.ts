// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Templates panel's preview switch (docs/spec/template-semantics.md, Preview): tiles
// show each template as it is until the user switches them to the page's own content.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { Template } from '../../types'
import { createDocument, createPage, createText } from '../../utils/factory'

// counts the keep-content previews computed, without changing them
const kept = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../../keep/apply', async (original) => {
  const real = await original<typeof import('../../keep/apply')>()
  return {
    ...real,
    keepContent: (...args: Parameters<typeof real.keepContent>) => {
      kept.calls++
      return real.keepContent(...args)
    },
  }
})

const KEY = 'gladoffice.artboard.templatePreview'

const poster: Template = {
  id: 'poster-1',
  name: 'Jazz poster',
  category: 'poster',
  tags: [],
  width: 1080,
  height: 1080,
  palette: ['#fdf6e3'],
  pages: [
    {
      id: 'p',
      background: '#fdf6e3',
      elements: [
        createText({ id: 't', role: 'title', text: 'Sample title', x: 40, y: 40, width: 900 }),
      ],
    },
  ],
}

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  // no IntersectionObserver: every tile counts as near the screen and draws
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
beforeEach(() => {
  kept.calls = 0
  localStorage.clear()
})
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function open(texts: string[]) {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    platform: {
      settings: { get: async (_: string, fallback: unknown) => fallback, set: async () => {} },
    },
    lang: 'en',
    blank: { width: 1080, height: 1080 },
    templates: { index: [poster], loadCategory: async () => [poster], load: async () => poster },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
  } as unknown as ArtboardEditorContext
  const handle = await mountEditor(host, context)
  dispose = () => handle.dispose()
  const doc = { ...createDocument({ width: 1080, height: 1080 }), kind: 'design' as const }
  doc.pages[0]!.elements = texts.map((text, i) =>
    createText({ text, x: 40, y: 40 + i * 120, width: 900 }),
  )
  editor.loadDoc(doc)
  flushSync()
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    )
  if (!host.querySelector('input[placeholder="Search templates"]')) button('Templates')!.click()
  flushSync()
  await tick()
  const tile = async () => {
    let found: HTMLButtonElement | undefined
    await vi.waitFor(() => {
      found = [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
        b.textContent?.includes('Jazz poster'),
      )
      expect(found).toBeDefined()
    })
    return found!
  }
  const group = () => host.querySelector<HTMLElement>('[data-template-preview]')
  return { host, button, tile, group }
}

it('tiles show the template as it is until the user switches to their content', async () => {
  const { button, tile, group } = await open(['Jazz night'])
  const first = await tile()
  await vi.waitFor(() => expect(first.textContent).toContain('Sample title'))
  // a moment for any preview that would be computed
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(first.textContent).not.toContain('Jazz night')
  expect(kept.calls).toBe(0)
  expect(group()?.getAttribute('aria-label')).toBe('Preview')
  expect(button('Template')!.getAttribute('aria-pressed')).toBe('true')

  button('My content')!.click()
  flushSync()
  await vi.waitFor(async () => expect((await tile()).textContent).toContain('Jazz night'))
  expect(kept.calls).toBeGreaterThan(0)
  expect(localStorage.getItem(KEY)).toBe('content')

  // and back: the template as it is
  button('Template')!.click()
  flushSync()
  await vi.waitFor(async () => expect((await tile()).textContent).toContain('Sample title'))
  expect(localStorage.getItem(KEY)).toBe('template')
})

it('the preview switch shows only when the page has something to keep', async () => {
  const { tile, group } = await open([])
  await tile()
  // an empty page: both previews are the same
  expect(group()).toBeNull()
  editor.addElements([createText({ text: 'Jazz night' })])
  flushSync()
  expect(group()).not.toBeNull()
  // a second, empty page: nothing to keep there
  editor.insertPages([createPage()], 1)
  editor.setPageIndex(1)
  flushSync()
  expect(group()).toBeNull()
  editor.setPageIndex(0)
  flushSync()
  expect(group()).not.toBeNull()
  // a deck with content offers it; its Slide Master view never previews content
  editor.loadDoc({ ...editor.doc, kind: 'deck' })
  flushSync()
  await tick()
  expect(group()).not.toBeNull()
  editor.enterMasterView()
  flushSync()
  expect(group()).toBeNull()
})

it('the preview switch remembers the last choice', async () => {
  localStorage.setItem(KEY, 'content')
  const { button, tile } = await open(['Jazz night'])
  expect(button('My content')!.getAttribute('aria-pressed')).toBe('true')
  await vi.waitFor(async () => expect((await tile()).textContent).toContain('Jazz night'))
  dispose?.()
  document.body.replaceChildren()

  // blocked storage: the template as it is, and switching still works
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked')
  })
  const again = await open(['Jazz night'])
  expect(again.button('Template')!.getAttribute('aria-pressed')).toBe('true')
  again.button('My content')!.click()
  flushSync()
  expect(again.button('My content')!.getAttribute('aria-pressed')).toBe('true')
})
