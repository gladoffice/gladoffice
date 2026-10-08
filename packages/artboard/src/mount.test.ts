// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import type { OfficeFile, Platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { parseOab } from './export/oab'
import { mountEditor, OAB_MIME, type ArtboardEditorContext } from './mount'
import { editor } from './store/editorStore.svelte'
import type { Template } from './types'
import { createText } from './utils/factory'

beforeAll(() => {
  // jsdom has no layout observers and no matchMedia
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
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function context(over: Partial<ArtboardEditorContext> = {}) {
  const stored = new Map<string, unknown>()
  const platform = {
    settings: {
      get: async <T>(key: string, fallback: T) => (stored.get(key) as T) ?? fallback,
      set: async <T>(key: string, value: T) => void stored.set(key, value),
    },
  } as unknown as Platform
  return {
    platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    ...over,
  } satisfies ArtboardEditorContext
}

function container() {
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.appendChild(el)
  return el
}

describe('mountEditor', () => {
  it('mounts a blank design, edits it and saves it as .oab bytes', async () => {
    const ctx = context({ blank: { width: 800, height: 600, name: 'Flyer' } })
    const handle = await mountEditor(container(), ctx)
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Flyer')
    expect(ctx.onDirty).toHaveBeenLastCalledWith(false)

    editor.addElements([createText({ id: 'hello', text: 'Hello' })])
    flushSync()
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)

    const file = await handle.save()
    flushSync()
    expect(ctx.onDirty).toHaveBeenLastCalledWith(false)
    expect(file.name).toBe('Flyer.oab')
    expect(file.mimeType).toBe(OAB_MIME)
    const doc = parseOab(new TextDecoder().decode(file.bytes))
    expect(doc.width).toBe(800)
    expect(doc.pages[0].elements.map((e) => e.id)).toEqual(['hello'])
    handle.dispose()
  })

  it('opens a saved file again and keeps its id and name', async () => {
    const first = await mountEditor(container(), context())
    editor.addElements([createText({ id: 'kept', text: 'Kept' })])
    const saved = await first.save()
    first.dispose()

    const file: OfficeFile = { ...saved, id: 'file-1', name: 'poster.oab' }
    const ctx = context({ file })
    const handle = await mountEditor(container(), ctx)
    expect(editor.doc.pages[0].elements.map((e) => e.id)).toEqual(['kept'])
    const again = await handle.save()
    expect(again.id).toBe('file-1')
    expect(again.name).toBe('poster.oab')
    handle.dispose()
  })

  it('creates a design from a template id', async () => {
    const template: Template = {
      id: 'poster-x',
      name: 'Sale poster',
      category: 'poster',
      tags: [],
      width: 300,
      height: 400,
      palette: ['#000'],
      pages: [{ id: 'p1', background: '#fff', elements: [createText({ text: 'SALE' })] }],
    }
    const load = vi.fn(async () => template)
    const ctx = context({ template: 'poster-x', templates: { index: [template], load } })
    const handle = await mountEditor(container(), ctx)
    expect(load).toHaveBeenCalledWith('poster-x')
    expect(ctx.onTitle).toHaveBeenLastCalledWith('Sale poster')
    expect(editor.doc.width).toBe(300)
    // a copy: new ids, the template data stays untouched
    expect(editor.doc.pages[0].id).not.toBe('p1')
    handle.dispose()
  })

  it('rejects a file that is not a design', async () => {
    const bytes = new TextEncoder().encode('{"hello":1}')
    const file: OfficeFile = { id: 'x', name: 'x.oab', bytes, mimeType: OAB_MIME, lastModified: 0 }
    await expect(mountEditor(container(), context({ file }))).rejects.toThrow('.oab')
  })

  it('switches language and theme live', async () => {
    const el = container()
    const handle = await mountEditor(el, context())
    expect(el.textContent).toContain('Export')
    await handle.setLang('fr')
    flushSync()
    expect(el.textContent).toContain('Exporter')
    await handle.setLang('de-AT')
    flushSync()
    expect(el.querySelector('.gladoffice-artboard')?.getAttribute('data-theme')).toBe('light')
    handle.setTheme('dark')
    flushSync()
    expect(el.querySelector('.gladoffice-artboard')?.getAttribute('data-theme')).toBe('dark')
    await handle.setLang('en')
    handle.setTheme('light')
    handle.dispose()
  })

  it('sends Ctrl+S to the host and leaves other pages’ keys alone', async () => {
    const el = container()
    const ctx = context()
    const handle = await mountEditor(el, ctx)
    el.querySelector<HTMLElement>('.oab-viewport')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }),
    )
    expect(ctx.request).toHaveBeenCalledWith('save')
    handle.dispose()
  })

  it('cleans up everything on dispose', async () => {
    // listeners added on window/document minus listeners removed, per event type
    const added = new Map<string, number>()
    const track = (target: Window | Document) => {
      const add = target.addEventListener.bind(target) as (...a: unknown[]) => void
      const remove = target.removeEventListener.bind(target) as (...a: unknown[]) => void
      vi.spyOn(target, 'addEventListener').mockImplementation((...a: unknown[]) => {
        added.set(a[0] as string, (added.get(a[0] as string) ?? 0) + 1)
        add(...a)
      })
      vi.spyOn(target, 'removeEventListener').mockImplementation((...a: unknown[]) => {
        added.set(a[0] as string, (added.get(a[0] as string) ?? 0) - 1)
        remove(...a)
      })
    }
    track(window)
    track(document)
    const el = container()
    const handle = await mountEditor(el, context())
    flushSync()
    handle.dispose()
    flushSync()
    expect(el.childElementCount).toBe(0)
    expect([...added].filter(([, n]) => n !== 0)).toEqual([])
  })

  it('one editor at a time: mounting again disposes the previous one', async () => {
    const a = container()
    await mountEditor(a, context())
    const b = container()
    const handle = await mountEditor(b, context())
    expect(a.childElementCount).toBe(0)
    expect(b.childElementCount).toBeGreaterThan(0)
    handle.dispose()
  })
})
