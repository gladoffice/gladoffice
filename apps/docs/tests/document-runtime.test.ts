// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { Editor } from '@tiptap/core'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { runtimeRoot } from './document-runtime-harness.svelte'
import { currentDocGeneration } from '../src/renderer/file-actions'
import { createDocumentController } from '../src/renderer/document-controller.svelte'
import { SPELLCHECK_KEY } from '../src/renderer/spellcheck-pref'

;(globalThis as { CSS?: unknown }).CSS ??= { escape: (value: string) => value }

const disposals: (() => void)[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const dispose of disposals.splice(0)) dispose()
  vi.restoreAllMocks()
})

function host(overrides: Partial<DesktopApi> = {}): DesktopApi {
  const noEvent = () => () => {}
  return new Proxy(overrides as DesktopApi, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key)
      if (String(key).startsWith('on')) return noEvent
      return vi.fn(async () => null)
    },
  })
}

function runtime(overrides: Partial<DesktopApi> = {}, web = true) {
  const api = host({
    consumePendingOpenDocx: async () => null,
    consumeNewBlankDoc: async () => true,
    consumeAiDocContent: async () => null,
    getSystemLocale: async () => 'en',
    ...overrides,
  })
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: ReturnType<typeof createDocumentController>
  let serializer: (() => Promise<{ bytes: Uint8Array; name: string }>) | undefined
  const dispose = runtimeRoot(() => {
    controller = createDocumentController({
      host: api,
      lang: () => 'en',
      root: () => target,
      webHost: web
        ? {
            pickComparisonFile: async () => null,
            onDirty: vi.fn(),
            requestSave: vi.fn(),
            register(fn) {
              serializer = fn
              return () => {
                serializer = undefined
              }
            },
          }
        : undefined,
    })
    controller.editor.unmount()
    controller.editor.mount(target)
  })
  disposals.push(() => {
    dispose()
    target.remove()
  })
  flushSync()
  return { api, controller, target, serialize: () => serializer!(), dispose }
}

it.each(['enabling', 'rechecking'] as const)(
  'Docs browser spelling preserves immediate selection and keyboard input after %s',
  async (transition) => {
    localStorage.setItem(SPELLCHECK_KEY, transition === 'enabling' ? '0' : '1')
    const respellKick = vi.fn(async () => {})
    const { controller } = runtime({ respellKick })
    try {
      await vi.waitFor(() => expect(controller.doc).not.toBeNull())
      controller.editor.setOptions({
        editorProps: {
          ...controller.editor.options.editorProps,
          handleScrollToSelection: () => true,
        },
      })
      controller.editor.commands.insertContent('First word')
      controller.editor.commands.setTextSelection({ from: 1, to: 6 })
      controller.editor.view.focus()
      if (transition === 'enabling') controller.setSpellcheck(true)
      else controller.setRespellNonce((previous) => previous + 1)
      flushSync()
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      expect(controller.editor.view.dom.getAttribute('spellcheck')).toBe('true')
      expect(document.getSelection()!.toString()).toBe('First')
      for (const type of ['keydown', 'keypress']) {
        const key = new KeyboardEvent(type, {
          key: 'q',
          code: 'KeyQ',
          bubbles: true,
          cancelable: true,
        })
        controller.editor.view.dom.dispatchEvent(key)
        expect(key.defaultPrevented, type).toBe(false)
      }
      const text = controller.editor.view.dom.querySelector('p')!.firstChild!
      document.getSelection()!.collapse(text, 2)
      document.dispatchEvent(new Event('selectionchange'))
      expect(controller.editor.state.selection.from).toBe(3)
      expect(controller.editor.getText()).toBe('First word')
      expect(respellKick).not.toHaveBeenCalled()
    } finally {
      controller.setSpellcheck(false)
      flushSync()
      localStorage.removeItem(SPELLCHECK_KEY)
    }
  },
)

it('Docs rune controller opens a blank document and serializes undoable edits', async () => {
  const { controller, serialize } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  flushSync()
  const before = await serialize()
  expect(before.bytes[0]).toBe(0x50)
  controller.editor.commands.insertContent('Document runtime edit')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  const edited = await serialize()
  expect(edited.bytes).not.toEqual(before.bytes)
  expect(controller.hasUnsavedChanges).toBe(true)
  controller.editor.commands.undo()
  expect(controller.editor.getText()).not.toContain('Document runtime edit')
})

it('Docs rune controller keeps file capabilities isolated between editors', async () => {
  const first = runtime()
  const second = runtime()
  await vi.waitFor(() => expect(first.controller.doc && second.controller.doc).toBeTruthy())
  first.controller.editor.commands.insertContent('First editor')
  second.controller.editor.commands.insertContent('Second editor')
  expect(first.controller.editor.getText()).toContain('First editor')
  expect(second.controller.editor.getText()).toContain('Second editor')
  expect(first.controller.editor.getText()).not.toContain('Second editor')
})

it('Docs rune controller does not hydrate a disposed editor after pending boot resolves', async () => {
  let resolve!: (value: null) => void
  const pending = new Promise<null>((done) => {
    resolve = done
  })
  const instance = runtime({ consumePendingOpenDocx: () => pending })
  instance.dispose()
  resolve(null)
  await pending
  await Promise.resolve()
  expect((instance.controller.editor as Editor).isDestroyed).toBe(true)
  expect(instance.controller.doc).toBeNull()
})

it('Docs saved adoption preserves undo and accumulated OOXML patches across repeated saves', async () => {
  const { controller, serialize } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  flushSync()
  controller.editor.commands.insertContent('Saved body')
  expect(controller.sections.length, controller.status).toBe(1)
  controller.ribbonActions.onHeader({ text: 'Saved header' })
  expect(controller.shownHeader?.text).toBe('Saved header')
  controller.ribbonActions.onSection({ ...controller.section!, marginLeft: 2200 })
  controller.upsertStyleDef({
    styleId: 'RuntimeSavedStyle',
    name: 'Runtime Saved Style',
    type: 'paragraph',
    rPr: { bold: true },
  })
  flushSync()
  const saved = await serialize()
  const before = controller.editor.state.doc
  expect(controller.adoptSavedFile({ ...saved, id: 'saved-file', name: 'Renamed.docx' })).toBe(true)
  flushSync()
  expect(controller.editor.state.doc).toBe(before)
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(controller.fieldValue('FILENAME')).toBe('Renamed.docx')
  controller.editor.commands.insertContent(' later')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  controller.editor.commands.undo()
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(false)
  const again = await serialize()
  const { parseDocx, readSectionSettings } = await import('@gladoffice/docx-engine')
  const parsed = await parseDocx(again.bytes)
  expect(parsed.headerText).toBe('Saved header')
  expect(readSectionSettings(parsed).marginLeft).toBe(2200)
  expect(parsed.styles.has('RuntimeSavedStyle')).toBe(true)
  expect(controller.adoptSavedFile({ ...again, id: 'saved-file', name: 'Renamed.docx' })).toBe(true)
})

it('Docs saved adoption keeps edits made during persistence dirty', async () => {
  const { controller, serialize } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  controller.editor.commands.insertContent('First version')
  flushSync()
  const saved = await serialize()
  controller.editor.commands.insertContent(' newer')
  flushSync()
  expect(
    controller.adoptSavedFile({ ...saved, id: 'saved-file', name: 'Saved.docx' }, { clean: false }),
  ).toBe(true)
  expect(controller.doc?.fileName).toBe('Saved.docx')
  expect(controller.hasUnsavedChanges).toBe(true)
})

it('Docs saved adoption rejects another document and disposed responses', async () => {
  const { controller, serialize, dispose } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  const saved = await serialize()
  await controller.resetFile()
  flushSync()
  expect(controller.adoptSavedFile({ ...saved, id: 'wrong-file', name: 'Wrong.docx' })).toBe(false)
  expect(controller.doc?.fileName).not.toBe('Wrong.docx')
  const next = await serialize()
  dispose()
  expect(controller.adoptSavedFile({ ...next, id: 'closed-file', name: 'Closed.docx' })).toBe(false)
})

it('Docs prepared import installs enriched content before its clean baseline', async () => {
  const { controller } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  const { importMarkdownFile, exportMarkdownFile } = await import('../src/renderer/markdown-files')
  const result = await importMarkdownFile(
    new TextEncoder().encode('# Prepared\n\n```ts\nconst value = 1\n```\n'),
  )
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error('The Markdown fixture did not import')
  expect(
    await controller.initializeDocument({
      file: { id: 'prepared.md', name: 'Prepared.md' },
      docxBytes: result.docxBytes,
      parsed: result.parsed,
      document: result.document,
    }),
  ).toBe(true)
  flushSync()
  expect(controller.doc?.fileName).toBe('Prepared.md')
  expect(controller.editor.getText()).toContain('Prepared')
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(controller.editor.can().undo()).toBe(false)
  const exported = await exportMarkdownFile(controller.editor.getJSON(), result.source)
  expect(exported.ok, JSON.stringify(exported.diagnostics)).toBe(true)
  controller.editor.commands.insertContent('Changed ')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
})

it('Docs prepared import cannot replace a disposed controller', async () => {
  const { controller, dispose } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  const { buildBlankDocx, parseDocx } = await import('@gladoffice/docx-engine')
  const docxBytes = await buildBlankDocx()
  const parsed = await parseDocx(docxBytes)
  dispose()
  expect(
    await controller.initializeDocument({
      file: { id: 'closed.md', name: 'Closed.md' },
      docxBytes,
      parsed,
    }),
  ).toBe(false)
})

it('Docs rune controllers do not serialize unrelated host save queues', async () => {
  let release!: (value: { ok: false }) => void
  const pending = new Promise<{ ok: false }>((resolve) => {
    release = resolve
  })
  const firstWrite = vi.fn(() => pending)
  const secondWrite = vi.fn(async () => ({ ok: false as const }))
  const first = runtime({ saveDocxNew: firstWrite }, false)
  const second = runtime({ saveDocxNew: secondWrite }, false)
  await vi.waitFor(() =>
    expect(first.controller.sections.length && second.controller.sections.length).toBeGreaterThan(
      0,
    ),
  )
  first.controller.editor.commands.insertContent('First host save')
  second.controller.editor.commands.insertContent('Second host save')
  const firstSave = first.controller.save(false)
  await vi.waitFor(() => expect(firstWrite).toHaveBeenCalledTimes(1))
  const secondSave = second.controller.save(false)
  try {
    await vi.waitFor(() => expect(secondWrite).toHaveBeenCalledTimes(1))
  } finally {
    release({ ok: false })
    await Promise.all([firstSave, secondSave])
  }
})

it('Docs prepared import respects an invalidated host request before replacement', async () => {
  const { controller } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  const original = controller.doc?.parsed
  const { buildBlankDocx, parseDocx } = await import('@gladoffice/docx-engine')
  const docxBytes = await buildBlankDocx()
  const parsed = await parseDocx(docxBytes)
  expect(
    await controller.initializeDocument({
      file: { id: 'stale.md', name: 'Stale.md' },
      docxBytes,
      parsed,
      isCurrent: () => false,
    }),
  ).toBe(false)
  expect(controller.doc?.parsed).toBe(original)
})

it('Docs host save completion cannot rename a replacement document', async () => {
  let release!: (value: { ok: true; path: string }) => void
  const pending = new Promise<{ ok: true; path: string }>((resolve) => {
    release = resolve
  })
  const write = vi.fn(() => pending)
  const { controller } = runtime({ saveDocxNew: write }, false)
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0))
  controller.editor.commands.insertContent('Document being saved')
  const saving = controller.save(false)
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  await controller.resetFile()
  const replacement = controller.doc
  release({ ok: true, path: 'Older document.docx' })
  await saving
  expect(controller.doc?.parsed).toBe(replacement?.parsed)
  expect(controller.doc?.filePath).toBeNull()
  expect(controller.doc?.fileName).toBe(replacement?.fileName)
})

it('Docs opaque save receipts acknowledge Markdown bytes and preserve later edits', async () => {
  const { controller } = runtime()
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0))
  controller.editor.commands.insertContent('Saved Markdown')
  const receipt = controller.captureSaveReceipt()!
  controller.editor.commands.insertContent(' newer edit')
  const saved = {
    id: 'source.md',
    name: 'Renamed.md',
    bytes: new TextEncoder().encode('Saved Markdown'),
  }
  expect(controller.adoptSavedFile(saved, { receipt, clean: false })).toBe(true)
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  expect(controller.fieldValue('FILENAME')).toBe('Renamed.md')
  controller.editor.commands.undo()
  flushSync()
  expect(controller.editor.getText()).toBe('Saved Markdown')
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(controller.adoptSavedFile(saved, { receipt })).toBe(false)
})

it('Docs section break schedules the existing document automatic save', async () => {
  const write = vi.fn(async () => ({ ok: false as const }))
  const { controller } = runtime({ saveDocx: write }, false)
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0))
  controller.setDoc({ ...controller.doc!, filePath: 'existing.docx' })
  flushSync()
  controller.insertSectionBreak('nextPage')
  flushSync()
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  expect(write).toHaveBeenCalledWith('existing.docx', expect.any(ArrayBuffer), true)
  expect(controller.pendingSectionSaveRef.current).toBe(false)
})

it('Docs prepared import wins over a pending blank bootstrap', async () => {
  const { buildBlankDocx, parseDocx } = await import('@gladoffice/docx-engine')
  const docxBytes = await buildBlankDocx()
  const parsed = await parseDocx(docxBytes)
  let resolve!: (value: null) => void
  const pending = new Promise<null>((done) => {
    resolve = done
  })
  const { controller } = runtime({ consumePendingOpenDocx: () => pending })
  expect(
    await controller.initializeDocument({
      file: { id: 'prepared', name: 'Prepared.docx' },
      docxBytes,
      parsed,
      document: {
        type: 'doc',
        content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Prepared wins' }] }],
      },
    }),
  ).toBe(true)
  resolve(null)
  await pending
  await new Promise((done) => setTimeout(done, 50))
  flushSync()
  expect(controller.doc?.parsed).toBe(parsed)
  expect(controller.editor.getText()).toBe('Prepared wins')
})

it('Docs acknowledged snapshots govern close checks and automatic save after undo', async () => {
  let check!: () => void
  const report = vi.fn()
  const write = vi.fn(async () => ({ ok: false as const }))
  const { controller } = runtime(
    {
      onCloseCheck: (callback) => {
        check = callback
        return () => {}
      },
      reportCloseCheck: report,
      saveDocx: write,
    },
    false,
  )
  await vi.waitFor(() => expect(controller.sections.length).toBeGreaterThan(0))
  controller.editor.commands.insertContent('Saved document')
  controller.ribbonActions.onHeader({ text: 'Saved metadata' })
  const saved = await controller.serializeDocument()
  expect(controller.adoptSavedFile({ ...saved, id: 'saved.docx' })).toBe(true)
  controller.setAutoSave(true)
  controller.editor.commands.insertContent(' later')
  controller.editor.commands.undo()
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(false)
  check()
  expect(report).toHaveBeenLastCalledWith({ dirty: false, autoSave: true, filePath: 'saved.docx' })
  window.dispatchEvent(new Event('blur'))
  await new Promise((done) => setTimeout(done, 50))
  expect(write).not.toHaveBeenCalled()
})

it('Docs scoped replacement generations preserve legacy AI invalidation', async () => {
  const first = runtime()
  const second = runtime()
  await vi.waitFor(() => expect(first.controller.doc && second.controller.doc).toBeTruthy())
  const firstGeneration = currentDocGeneration(first.controller.editor)
  const secondGeneration = currentDocGeneration(second.controller.editor)
  const legacyGeneration = currentDocGeneration()
  await first.controller.resetFile()
  expect(currentDocGeneration(first.controller.editor)).toBeGreaterThan(firstGeneration)
  expect(currentDocGeneration(second.controller.editor)).toBe(secondGeneration)
  expect(currentDocGeneration()).toBeGreaterThan(legacyGeneration)
})

it('Docs external links open without an opener or referrer', async () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const { controller } = runtime()
  await vi.waitFor(() => expect(controller.doc).not.toBeNull())
  controller.openLink('https://example.com/page')
  expect(open).toHaveBeenCalledWith('https://example.com/page', '_blank', 'noopener,noreferrer')
})
