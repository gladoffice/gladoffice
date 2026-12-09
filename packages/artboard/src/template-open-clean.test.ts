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
import { createText } from './utils/factory'
import { readGlad } from './export/glad-package'

// jsdom renders no sound: each library piece comes back as a short clip once `rendered` is
// (at once unless a test holds it)
const music = vi.hoisted(() => ({ rendered: Promise.resolve() }))
vi.mock('./video/template-music', () => ({
  renderTemplateMusic: async (clips: readonly AudioClip[]) => {
    await music.rendered
    return {
      clips: clips.map((clip) => ({ ...clip, src: 'data:audio/wav;base64,' })),
      failed: false,
    }
  },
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
  music.rendered = Promise.resolve()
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
  return { handle, ctx }
}

/** what joins after the first draw: the music, the fonts, a settle pass */
async function settled() {
  await templateMusicReady()
  for (let i = 0; i < 5; i++) {
    await tick()
    await new Promise((done) => setTimeout(done, 0))
    flushSync()
  }
}

const withMusic = (t: Template) => !!(t as { audio?: unknown[] }).audio?.length

describe('opening a template', () => {
  const kinds: [string, string, ((t: Template) => boolean)?][] = [
    ['Video, with library music', 'video', withMusic],
    ['Video, no music', 'video', (t) => !withMusic(t)],
    ['Design', 'poster'],
    ['Slides', 'presentation'],
    ['Web', 'website'],
    ['App', 'mobile-app'],
  ]
  for (const [kind, category, want] of kinds)
    it(`a ${kind} template opened and left as it is has no unsaved edit`, async () => {
      const { handle, ctx } = await openTemplate(firstTemplate(category, want))
      await settled()
      expect(ctx.onEdit).not.toHaveBeenCalled()
      expect(ctx.onDirty).not.toHaveBeenCalledWith(true)
      expect(editor.dirty).toBe(false)
      // still a document no file holds yet: Save is on
      expect(editor.unsaved).toBe(true)
      handle.dispose()
    }, 60_000)

  it("a Video template's music that joins while the first save writes keeps it unsaved", async () => {
    let release!: () => void
    music.rendered = new Promise((done) => (release = done))
    const { handle, ctx } = await openTemplate(firstTemplate('video', withMusic))
    const saving = handle.save()
    release()
    await templateMusicReady()
    const file = await saving
    handle.saved?.({ ...file, id: 'f1' } as never)
    await settled()
    // the file holds no music: the tab is unsaved, and closing it asks
    const written = (await readGlad(file.bytes)).audio ?? []
    expect(editor.doc.audio!.length).toBeGreaterThan(written.length)
    expect(editor.dirty).toBe(true)
    expect(ctx.onEdit).toHaveBeenCalled()
    handle.dispose()
  }, 60_000)

  it("a Video template's music that joins before the host confirms the write keeps it unsaved", async () => {
    let release!: () => void
    music.rendered = new Promise((done) => (release = done))
    const { handle, ctx } = await openTemplate(firstTemplate('video', withMusic))
    const file = await handle.save()
    // the host is still writing the file
    release()
    await templateMusicReady()
    handle.saved?.({ ...file, id: 'f1' } as never)
    await settled()
    expect(editor.dirty).toBe(true)
    expect(ctx.onEdit).toHaveBeenCalled()
    handle.dispose()
  }, 60_000)

  it("a Video template's music joins an edit made while it renders, under that edit", async () => {
    let release!: () => void
    music.rendered = new Promise((done) => (release = done))
    const { handle, ctx } = await openTemplate(firstTemplate('video', withMusic))
    const opened = editor.doc.audio?.length ?? 0
    editor.addElements([createText({ id: 'mine', text: 'Mine' })])
    flushSync()
    release()
    await settled()
    expect(ctx.onEdit).toHaveBeenCalled()
    expect(editor.doc.audio!.length).toBeGreaterThan(opened)
    handle.dispose()
  }, 60_000)
})
