// SPDX-License-Identifier: Apache-2.0
// Edit as a document (docs/spec/viewers.md, E-book): the File row's button converts the
// book to DOCX and opens it in a new Docs tab. foliate-js reads the book for real; only its
// view, which jsdom cannot lay out, is a stand-in.
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { strFromU8, unzipSync } from 'fflate'
import { tick } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { writeEpub } from '../src/epub-write'
import { sampleBook, sampleCbz } from './fixtures'

vi.mock('../src/vendor/foliate-js/view.js', async (importOriginal) => {
  // the real module (makeBook) without its view element, which a stand-in replaces
  const define = customElements.define.bind(customElements)
  customElements.define = (name, ctor, options) => {
    if (name !== 'foliate-view') define(name, ctor, options)
  }
  const real = await importOriginal<Record<string, unknown>>()
  customElements.define = define
  class FakeView extends HTMLElement {
    renderer = Object.assign(document.createElement('div'), { setStyles() {} })
    async open() {}
    async init() {}
    async addAnnotation() {}
    close() {}
  }
  define('foliate-view', FakeView)
  return real
})

const { mountEditor } = await import('../src/index')

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

// jsdom has no matchMedia; the reader follows the theme with it
window.matchMedia ??= (() => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
})) as never

let container: HTMLElement
afterEach(() => container?.remove())

async function open(name: string, bytes: Uint8Array) {
  const context: EditorContext = {
    file: { id: 'b', name, bytes, mimeType: '', lastModified: 0 } as OfficeFile,
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    onOpenFailed: vi.fn(),
    openNew: vi.fn(),
  }
  container = document.createElement('div')
  document.body.append(container)
  const handle = await mountEditor(container, context)
  for (let i = 0; i < 5; i++) await tick()
  return { context, handle }
}

const editButton = () =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    b.textContent!.includes('Edit as a document'),
  )

test('Edit as a document opens the book as a DOCX with its chapters as headings', async () => {
  const { context, handle } = await open('A Test Book.epub', writeEpub(sampleBook()))
  editButton()!.click()
  await vi.waitFor(() => expect(context.openNew).toHaveBeenCalled(), { timeout: 20_000 })
  const docx = vi.mocked(context.openNew!).mock.calls[0]![0]
  expect(docx.name).toBe('A Test Book.docx')
  expect(docx.mimeType).toBe(
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  )
  const xml = strFromU8(unzipSync(docx.bytes)['word/document.xml']!)
  const headings = [...xml.matchAll(/<w:p\b.*?<\/w:p>/gs)]
    .map((m) => m[0])
    .filter((p) => /w:pStyle w:val="Heading1"/.test(p))
    .map((p) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((t) => t[1]).join(''))
  expect(headings).toEqual(['Chapter One', 'Chapter Two'])
  // the viewer stays on the book, which is never changed
  expect(context.onDirty).not.toHaveBeenCalledWith(true)
  expect(editButton()!.disabled).toBe(false)
  handle.dispose()
})

test('a comic has no Edit as a document', async () => {
  const { handle } = await open('comic.cbz', sampleCbz())
  expect(editButton()).toBeUndefined()
  handle.dispose()
})
