// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Font embedding in the artboard editor (docs/spec/font-embedding.md, 1, 2 and 5).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { EmbedFace, FontUse, KeptFamily, StoredFace } from '@gladoffice/platform/font-embed'
import { embedFaces } from '@gladoffice/fonts/embed'
import { toBase64 } from '@gladoffice/platform/base64'
import type { Platform } from '@gladoffice/platform'
import { readGlad, writeGlad } from './export/glad-package'
import { GLADOFFICE_MIME, mountEditor, type ArtboardEditorContext } from './mount'
import { editor } from './store/editorStore.svelte'
import { createDocument, createText } from './utils/factory'
import { loadLazyParts } from './components/lazy-parts'
import { resetDeckFonts } from './fonts/deck-fonts'
import { clearToast, lastToast } from '../dev/src/toasts'

const ttf = new Uint8Array(
  readFileSync(resolve(import.meta.dirname, '../../ui/src/fonts/Carlito-Regular.ttf')),
)
const SRC = `data:font/ttf;base64,${toBase64(ttf)}`

// the core (packages/fonts) is tested on its own: here it gives the stored faces back
const core = vi.hoisted(() => ({ uses: [] as FontUse[][] }))
vi.mock('@gladoffice/fonts/embed', async (actual) => ({
  ...(await actual<typeof import('@gladoffice/fonts/embed')>()),
  fontEmbedRows: vi.fn(async (uses: FontUse[]) => {
    core.uses.push(uses)
    return uses.map((use) => ({
      family: use.family,
      status: 'stored',
      selectable: true,
      checked: true,
      star: false,
      styles: Object.keys(use.text),
    }))
  }),
  embedFaces: vi.fn(async (_uses: FontUse[], stored: StoredFace[]) => ({
    faces: stored.map((face): EmbedFace => ({ ...face, stored: true })),
    kept: [],
  })),
}))

/** what each FontFace was made with, and in what order against the first draw */
const events = vi.hoisted(() => [] as string[])

beforeAll(() => loadLazyParts(), 120_000)
beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  globalThis.FontFace = class {
    constructor(
      readonly family: string,
      _source: ArrayBuffer,
      readonly descriptors: FontFaceDescriptors,
    ) {
      events.push(`face ${family} ${descriptors.weight} ${descriptors.style}`)
    }
    load() {
      return Promise.resolve(this)
    }
  } as never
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
  resetDeckFonts()
  events.length = 0
  document.body.replaceChildren()
})

function container() {
  const el = document.createElement('div')
  document.body.appendChild(el)
  return el
}

const context = (over: Partial<ArtboardEditorContext> = {}) =>
  ({
    platform: {
      settings: { get: async <T>(_key: string, fallback: T) => fallback, set: async () => {} },
    } as unknown as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onDocKind: vi.fn(() => events.push('kind')),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...over,
  }) satisfies ArtboardEditorContext

async function fontFile() {
  const doc = createDocument({ name: 'Fonts', width: 800, height: 600 })
  doc.pages[0]!.elements.push(createText({ id: 't', text: 'Hi', fontFamily: 'Test Sans' }))
  doc.fonts = {
    embed: true,
    scope: 'characters',
    files: [
      { family: 'Test Sans', style: 'regular', src: SRC },
      { family: 'Test Sans', style: 'boldItalic', src: SRC },
    ],
  }
  return {
    id: 'f',
    name: 'Fonts.glad',
    bytes: await writeGlad(doc),
    mimeType: GLADOFFICE_MIME,
    lastModified: 0,
  }
}

describe('font embedding in the artboard editor', () => {
  it('a .glad with embedded fonts opens and registers each face before drawing', async () => {
    const file = await fontFile()
    const handle = await mountEditor(container(), context({ file }))
    expect(events).toEqual([
      'face Test Sans 400 normal',
      'face Test Sans 700 italic',
      // the editor's first report comes once it has drawn
      'kind',
      ...events.slice(3),
    ])
    expect(
      [...(document.fonts as unknown as Set<{ family: string }>)].map((f) => f.family),
    ).toEqual(['Test Sans', 'Test Sans'])
    // the faces are kept aside as the stored faces, the setting stays in the document
    expect(editor.doc.fonts).toEqual({ embed: true, scope: 'characters' })
    const state = await handle.fontEmbedding!()
    expect(state.setting).toEqual({ embed: true, scope: 'characters', families: null })
    expect(state.rows.map((row) => row.family)).toContain('Test Sans')
    // an unchanged save writes them back as they were (jsdom measures the text box anew)
    const [saved, original] = [unzipSync((await handle.save()).bytes), unzipSync(file.bytes)]
    const media = (files: Record<string, Uint8Array>) =>
      Object.entries(files).filter(([name]) => name.startsWith('media/'))
    expect(media(saved)).toEqual(media(original))
    const fonts = (files: Record<string, Uint8Array>) =>
      JSON.parse(strFromU8(files['document.json']!)).fonts
    expect(fonts(saved)).toEqual(fonts(original))
    handle.dispose()
  })

  it('a save names the fonts it could not embed, a recovery copy says nothing', async () => {
    const kept = ['Test Sans', 'Other Sans'].map((family): KeptFamily => ({
      family,
      reason: 'unreadable',
    }))
    const pptx = new Uint8Array(
      readFileSync(
        resolve(import.meta.dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx'),
      ),
    )
    const deck = {
      ...createDocument({ width: 960, height: 540 }),
      kind: 'deck' as const,
      fonts: { embed: true, scope: 'characters' as const },
    }
    // the saver names a loss once, here to the recovery copy; the user's save says it
    let lost = 2
    const sources: [Partial<ArtboardEditorContext>, string | undefined][] = [
      [{ file: await fontFile() }, undefined],
      [
        {
          file: { id: 'd', name: 'Deck.pptx', bytes: pptx, mimeType: '', lastModified: 0 },
          fromPptx: async () => ({
            doc: deck,
            report: { compat: [], items: [] },
            loaded() {},
            save: async () => {
              const skipped = lost
              lost = 0
              return { bytes: pptx, skipped }
            },
          }),
        },
        '2 elements could not be exported to PowerPoint',
      ],
    ]
    for (const [over, notice] of sources) {
      const handle = await mountEditor(container(), context(over))
      vi.mocked(embedFaces).mockResolvedValue({ faces: [], kept })
      clearToast()
      expect((await handle.save({ background: true })).unembedded).toBeUndefined()
      expect(lastToast()).toBeNull()
      expect((await handle.save()).unembedded).toEqual(['Test Sans', 'Other Sans'])
      expect(lastToast()?.text).toBe(notice)
      lost = 2 // two more, which the export is the first to lose
      if (over.fromPptx)
        expect((await handle.exportAs!('pptx')).notices).toEqual([
          'Exported. Not embedded, so other devices may show another font: Test Sans, Other Sans. ' +
            notice,
        ])
      // the next one could: nothing is left to say of the fonts
      vi.mocked(embedFaces).mockResolvedValue({ faces: [], kept: [] })
      expect((await handle.save()).unembedded).toEqual([])
      handle.dispose()
    }
  })

  it('every design saves as .glad, a format that embeds fonts', async () => {
    const handle = await mountEditor(container(), context({ blank: { width: 400, height: 300 } }))
    // the ZIP and the folder form (docs/spec/editors/design.md, The folder form)
    expect(handle.saveFormats?.()).toEqual([
      { id: 'glad', extensions: ['glad'], mimeType: GLADOFFICE_MIME, fonts: true },
      {
        id: 'glad_folder',
        extensions: ['glad'],
        mimeType: GLADOFFICE_MIME,
        folder: true,
        fonts: true,
      },
    ])
    handle.dispose()
  })

  it('the Save As font choice reaches the editor and is stored in the document', async () => {
    const ctx = context({ blank: { width: 400, height: 300 } })
    const handle = await mountEditor(container(), ctx)
    flushSync()
    const undoable = editor.past.length
    const saved = await handle.save({
      format: 'glad',
      fonts: { embed: false, scope: 'slices', families: ['Lora'] },
    })
    // stored (and saved with the file), unsaved until the host writes it, no undo step
    expect(editor.doc.fonts).toEqual({ embed: false, scope: 'slices', families: ['Lora'] })
    expect(editor.past.length).toBe(undoable)
    expect(JSON.parse(strFromU8(unzipSync(saved.bytes)['document.json']!))).toMatchObject({
      schema: 6,
      fonts: { embed: false, scope: 'slices', families: ['Lora'] },
    })
    flushSync()
    expect(ctx.onDirty).toHaveBeenLastCalledWith(true)
    handle.saved?.(saved)
    flushSync()
    expect(editor.dirty).toBe(false)
    // an AI's save follows the stored setting
    const again = await handle.save({ agent: true })
    expect((await readGlad(again.bytes)).fonts).toEqual(editor.doc.fonts)
    handle.dispose()
  })
})
