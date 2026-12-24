// SPDX-License-Identifier: Apache-2.0
// Document properties › Info on save (docs/spec/document-info.md, Editors): the Info chosen
// in the session is written after the Office repair; without a choice the save is as before.
import { expect, it, vi } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { Editor } from '@tiptap/core'
import { unzipSync } from 'fflate'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { loadFile } from '../src/renderer/file-actions'
import { buildDocBytes } from '../src/renderer/doc-bytes'
import { fileActionContext } from './helpers/save-editor'
;(globalThis as { CSS?: unknown }).CSS ??= { escape: (v: string) => v }

const FILE = path.join(__dirname, '../../../fixtures/docs/01-styles-headings.docx')

it('a save writes the chosen Info and leaves an unchanged file as it was', async () => {
  setModuleLang('en')
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  try {
    const { ctx, state } = fileActionContext(editor)
    const bytes = new Uint8Array(fs.readFileSync(FILE))
    const name = path.basename(FILE)
    expect(await loadFile(ctx, { path: null, name, hash: name, bytes } as never)).toBe('ok')
    await vi.waitFor(() => expect(state.docLoading).not.toBe(true), { timeout: 60000 })
    // opening resets the session's choice
    expect(state.docInfo).toBeNull()

    const plain = (await buildDocBytes(ctx))!
    expect(readDocInfo(plain)).toEqual(readDocInfo(bytes))

    const chosen = {
      ...readDocInfo(bytes),
      title: 'Quarterly report',
      authors: [{ name: 'Ann Lee' }, { name: 'Bo Chen' }],
      description: 'Results',
      company: 'Acme & Co',
    }
    state.docInfo = chosen
    const saved = (await buildDocBytes(ctx))!
    expect(readDocInfo(saved)).toEqual(chosen)
    // only the properties parts differ from the save without a choice
    const before = unzipSync(plain)
    const after = unzipSync(saved)
    const changed = Object.keys(after).filter(
      (part) => !before[part] || Buffer.compare(before[part]!, after[part]!) !== 0,
    )
    expect(
      changed.every(
        (part) =>
          part.startsWith('docProps/') || part.endsWith('.rels') || part === '[Content_Types].xml',
      ),
    ).toBe(true)
    expect(changed).toContain('docProps/core.xml')
  } finally {
    editor.destroy()
  }
}, 120000)

it('with Remove personal information on, a save writes no author or company back', async () => {
  setModuleLang('en')
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  try {
    const { ctx, state } = fileActionContext(editor)
    const bytes = new Uint8Array(fs.readFileSync(FILE))
    const name = path.basename(FILE)
    expect(await loadFile(ctx, { path: null, name, hash: name, bytes } as never)).toBe('ok')
    await vi.waitFor(() => expect(state.docLoading).not.toBe(true), { timeout: 60000 })
    state.docInfo = {
      title: 'Quarterly report',
      authors: [{ name: 'Ann Lee' }],
      company: 'Acme & Co',
    }
    state.removePersonalInfo = true
    state.removePersonalInfoDirty = true
    const saved = readDocInfo((await buildDocBytes(ctx))!)
    expect(saved.title).toBe('Quarterly report')
    expect(saved.authors).toBeUndefined()
    expect(saved.company).toBeUndefined()
  } finally {
    editor.destroy()
  }
}, 120000)

it('a changed save drops the old thumbnail and title lists, an unchanged one is the same file', async () => {
  setModuleLang('en')
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  try {
    const { ctx, state } = fileActionContext(editor)
    const name = 'old-content.docx'
    const bytes = new Uint8Array(
      fs.readFileSync(path.join(__dirname, '../../../packages/ooxml-repair/tests/fixtures', name)),
    )
    expect(await loadFile(ctx, { path: null, name, hash: name, bytes } as never)).toBe('ok')
    await vi.waitFor(() => expect(state.docLoading).not.toBe(true), { timeout: 60000 })
    expect(Buffer.compare((await buildDocBytes(ctx))!, bytes)).toBe(0)

    editor.commands.insertContentAt(1, 'New ')
    const saved = unzipSync((await buildDocBytes(ctx))!)
    const old = Object.keys(saved).filter((part) => Buffer.from(saved[part]!).includes('OLD-'))
    expect(old).toEqual([])
    expect(Object.keys(saved)).not.toContain('docProps/thumbnail.jpeg')
  } finally {
    editor.destroy()
  }
}, 120000)
