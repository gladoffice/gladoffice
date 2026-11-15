// SPDX-License-Identifier: Apache-2.0
// Dev-only page driven by packages/templates/tools/settle-geometry.mjs: a template opened in
// the real editor, each page drawn on its canvas until the measured text heights, the
// pictures' aspects and the relayout of the first edit change nothing more; the settled
// pages come back. Not part of the production build.
import './capabilities'
import type { Platform } from '@gladoffice/platform'
import { flushSync } from 'svelte'
import { mountEditor, type ArtboardEditorHandle } from '../../src/mount'
import { editor, relaidOut } from '../../src/store/editorStore.svelte'
import { createDocument } from '../../src/utils/factory'
import { docKindFor } from '../../src/utils/pages'
import type { ArtboardDocument, Page, Template } from '../../src/types'

declare global {
  interface Window {
    /** the template's pages as the editor leaves them once nothing changes any more */
    __settle: (t: Template, opts?: { quietMs?: number; rounds?: number }) => Promise<{ pages: Page[]; rounds: number[] }>
  }
}

const settings = new Map<string, unknown>()
const platform = {
  settings: {
    get: async <T>(key: string, fallback: T) => (settings.get(key) as T) ?? fallback,
    set: async <T>(key: string, value: T) => void settings.set(key, value),
  },
} as unknown as Platform

let handle: ArtboardEditorHandle | null = null
const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** until the document has not changed for `quietMs` (fonts and pictures loaded) */
async function quiet(quietMs: number) {
  const deadline = Date.now() + 20_000
  let doc = editor.doc
  let since = Date.now()
  while (Date.now() < deadline) {
    flushSync()
    await frame()
    await frame()
    await document.fonts.ready
    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)))
    if (editor.doc !== doc) {
      doc = editor.doc
      since = Date.now()
    } else if (Date.now() - since >= quietMs) return
    await wait(50)
  }
}

window.__settle = async (t, opts = {}) => {
  const quietMs = opts.quietMs ?? 400
  handle ??= await mountEditor(document.getElementById('editor')!, {
    platform,
    lang: 'en',
    theme: 'light',
    onDirty: () => undefined,
    onTitle: () => undefined,
    exportFile: async () => true,
    blank: { width: 1080, height: 1080 },
  } as never)
  const doc: ArtboardDocument = {
    ...createDocument({ width: t.width, height: t.height }),
    kind: docKindFor(t.category),
    template: t.id,
    pages: structuredClone(t.pages) as Page[],
  }
  editor.loadDoc(doc)
  const rounds: number[] = []
  for (let i = 0; i < doc.pages.length; i++) {
    editor.setPageIndex(i)
    await quiet(quietMs)
    // the relayout every edit runs (store/editorStore.svelte.ts), until the canvas measures
    // the same heights the layout gives
    let n = 0
    for (; n < (opts.rounds ?? 6); n++) {
      const laid = relaidOut(editor.doc, i)
      if (laid === editor.doc) break
      editor.doc = laid
      await quiet(quietMs)
    }
    rounds.push(n)
  }
  return { pages: JSON.parse(JSON.stringify(editor.doc.pages)) as Page[], rounds }
}
