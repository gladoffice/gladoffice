// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Opening a template is no edit (docs/spec/shell.md, Save state): a document made from a
// template of every artboard kind, left as it opened and closed, asks nothing. What joins
// it after the first draw (a video template's library music) is part of the opening.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Platform } from '@gladoffice/platform'
import { mountEditor, type ArtboardEditorContext } from './mount'
import { editor } from './store/editorStore.svelte'
import { templateMusicReady } from './components/template-music-wait.svelte'
import type { AudioClip, Template } from './types'

// jsdom renders no sound: each library piece comes back as a short clip at once
vi.mock('./video/template-music', () => ({
  renderTemplateMusic: async (music: readonly AudioClip[]) => ({
    clips: music.map((clip) => ({ ...clip, src: 'data:audio/wav;base64,' })),
    failed: false,
  }),
}))

const TEMPLATES = join(__dirname, '../../templates/templates')

/** the first template of `category` that `want` accepts */
function firstTemplate(category: string, want: (t: Template) => boolean = () => true): Template {
  for (const file of readdirSync(TEMPLATES).sort()) {
    if (!file.startsWith(category.split('-')[0]!)) continue
    const t = JSON.parse(readFileSync(join(TEMPLATES, file), 'utf8')) as Template
    if (t.category === category && want(t)) return t
  }
  throw new Error(`no ${category} template`)
}

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve(), load: async () => [] }),
  })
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
  Element.prototype.scrollIntoView = () => {}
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

async function openTemplate(template: Template) {
  const settings = new Map<string, unknown>()
  const platform = {
    settings: {
      get: async <T>(key: string, fallback: T) => (settings.get(key) as T) ?? fallback,
      set: async <T>(key: string, value: T) => void settings.set(key, value),
    },
  } as unknown as Platform
  const ctx = {
    platform,
    lang: 'en',
    onDirty: vi.fn(),
    onEdit: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    template: template.id,
    templates: {
      index: [template],
      loadCategory: async () => [template],
      load: async () => structuredClone(template),
    },
  } satisfies ArtboardEditorContext
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, ctx)
  flushSync()
  // what joins after the first draw: the music, the fonts, a settle pass
  await templateMusicReady()
  for (let i = 0; i < 5; i++) {
    await tick()
    await new Promise((done) => setTimeout(done, 0))
    flushSync()
  }
  return { handle, ctx }
}

describe('opening a template', () => {
  const kinds: [string, string, ((t: Template) => boolean)?][] = [
    ['Video, with library music', 'video', (t) => !!(t as { audio?: unknown[] }).audio?.length],
    ['Video, no music', 'video', (t) => !(t as { audio?: unknown[] }).audio?.length],
    ['Design', 'poster'],
    ['Slides', 'presentation'],
    ['Web', 'website'],
    ['App', 'mobile-app'],
  ]
  for (const [kind, category, want] of kinds)
    it(`a ${kind} template opened and left as it is has no unsaved edit`, async () => {
      const { handle, ctx } = await openTemplate(firstTemplate(category, want))
      expect(ctx.onEdit).not.toHaveBeenCalled()
      expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
      expect(editor.dirty).toBe(false)
      // still a document no file holds yet: Save is on
      expect(editor.unsaved).toBe(true)
      handle.dispose()
    }, 60_000)
})
