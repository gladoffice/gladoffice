// SPDX-License-Identifier: Apache-2.0
// Office compatibility on save (docs/spec/architecture.md): every pagination-corpus .docx
// and every file of the Office test corpus (fixtures/docs) opens and saves through the
// Docs editor's own path (loadFile -> buildDocBytes), and the saved package passes the
// ISO/IEC 29500 Transitional schema check (tools/ooxml-validate; skips without xmllint).
// GLADOFFICE_DOCX_CORPUS=dir1,dir2 adds local folders of .docx files (not committed).
import { expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { buildDocBytes, loadFile } from '../src/renderer/file-actions'

const CORPUS = path.join(__dirname, 'pagination-corpus/docx')
const FIXTURES = path.join(__dirname, '../../../fixtures/docs')
const dirs = [
  CORPUS,
  FIXTURES,
  ...(process.env.GLADOFFICE_DOCX_CORPUS ?? '').split(',').filter(Boolean),
]
const files = dirs.flatMap((dir) =>
  fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.docx'))
    .sort()
    .map((f) => path.join(dir, f)),
)
/** each file's saved package, by path, for the schema check */
const saves = new Map<string, Uint8Array>()
;(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v }

/** a FileActionContext whose setters store into `state`, as the controller's do */
function context(editor: Editor) {
  const state: Record<string, unknown> = {
    editor,
    dirtyRef: { current: false },
    host: {},
    inkAnnotations: [],
    sectionsDirty: [],
    pgNumDirtySections: [],
    sectionHfEdits: {},
    hfLinks: {},
    styleUpserts: {},
  }
  const ctx = new Proxy(state, {
    get(target, key: string) {
      if (key in target) return target[key]
      if (/^set[A-Z]/.test(key)) {
        const name = key[3]!.toLowerCase() + key.slice(4)
        return (v: unknown) => {
          target[name] = typeof v === 'function' ? v(target[name]) : v
        }
      }
      if (key.startsWith('on') || key === 'forgetDeletedComments') return () => {}
      if (key.endsWith('Dirty')) return false
      return undefined
    },
  })
  return { ctx: ctx as never, state }
}

it.each(files.map((f) => [path.basename(f), f]))(
  '%s opens and saves through the Docs editor',
  async (name, file) => {
    setModuleLang('en')
    const editor = new Editor({
      element: document.body.appendChild(document.createElement('div')),
      extensions: editorExtensions,
    })
    try {
      const { ctx, state } = context(editor)
      const bytes = new Uint8Array(fs.readFileSync(file))
      expect(await loadFile(ctx, { path: null, name, hash: name, bytes } as never)).toBe('ok')
      await vi.waitFor(() => expect(state.docLoading).not.toBe(true), { timeout: 60000 })
      const saved = await buildDocBytes(ctx)
      expect(saved).toBeTruthy()
      if (name === 'simple.docx' || name === 'fixture-simple.docx') {
        const xml = await (await JSZip.loadAsync(saved!)).file('word/styles.xml')!.async('string')
        expect(xml).not.toContain('<w:docDefaults')
      }
      saves.set(file, saved!)
    } finally {
      editor.destroy()
    }
  },
  120000,
)

it.skipIf(!xmllintAvailable()).each(files.map((f) => [path.basename(f), f]))(
  'a saved %s passes the Office schema check',
  async (_name, file) => {
    const saved = saves.get(file)
    expect(saved, 'the open-and-save case above failed').toBeTruthy()
    expect(await validateOoxml(saved!)).toEqual([])
  },
  60000,
)
