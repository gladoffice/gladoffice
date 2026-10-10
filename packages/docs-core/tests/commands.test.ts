// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { undoDepth } from '@tiptap/pm/history'
import { editorExtensions } from '../src/editor/extensions'
import { setModuleLang } from '../src/i18n/locale'
import { createCommandRegistry, type DocsCommand } from '../src/commands'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})

function formatting() {
  setModuleLang('en')
  const editor = new Editor({
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Text' }] }],
    },
  })
  editors.push(editor)
  editor.commands.selectAll()
  const bold: DocsCommand = {
    id: 'bold',
    labelKey: 'appFontBold',
    group: 'text',
    shortcuts: [{ code: 'KeyB', modifier: 'mod' }],
    enabled: () => editor.isEditable,
    checked: () => editor.isActive('bold'),
    run: () => editor.commands.toggleMark('bold'),
  }
  return { editor, bold, registry: createCommandRegistry([bold]) }
}

it('Docs command state reflects editor selection and editability', async () => {
  const { editor, registry } = formatting()
  expect(registry.state('bold')).toMatchObject({ label: 'Bold', enabled: true, checked: false })
  expect(await registry.execute('bold')).toBe(true)
  expect(registry.state('bold').checked).toBe(true)
  expect(editor.getHTML()).toContain('<strong>')
  editor.commands.undo()
  expect(registry.state('bold').checked).toBe(false)
  editor.setEditable(false)
  expect(registry.state('bold').enabled).toBe(false)
})

it('Docs disabled commands leave content and undo history unchanged', async () => {
  const { editor, registry } = formatting()
  editor.setEditable(false)
  const before = editor.getJSON()
  const history = undoDepth(editor.state)
  expect(await registry.execute('bold')).toBe(false)
  const event = new KeyboardEvent('keydown', { code: 'KeyB', ctrlKey: true, cancelable: true })
  expect(await registry.dispatchShortcut(event, { inEditor: true })).toBe(false)
  expect(event.defaultPrevented).toBe(true)
  expect(editor.getJSON()).toEqual(before)
  expect(undoDepth(editor.state)).toBe(history)
})

it('Docs command registry rejects unknown IDs and duplicate definitions', async () => {
  const { bold, registry } = formatting()
  expect(() => createCommandRegistry([bold, bold])).toThrow('Duplicate Docs command: bold')
  await expect(registry.execute('missing')).rejects.toThrow('Unknown Docs command: missing')
})

it('Docs shortcuts claim handled keys synchronously and respect input composition', async () => {
  let finish!: () => void
  const run = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve
      }),
  )
  const registry = createCommandRegistry([
    {
      id: 'link',
      labelKey: 'ribbonLink',
      group: 'insert',
      run,
      shortcuts: [{ code: 'KeyK', modifier: 'mod' }],
    },
  ])
  const key = (options: KeyboardEventInit = {}) =>
    new KeyboardEvent('keydown', {
      code: 'KeyK',
      metaKey: true,
      cancelable: true,
      ...options,
    })
  const owned = key()
  owned.preventDefault()
  for (const event of [owned, key({ isComposing: true }), key({ altKey: true })]) {
    expect(await registry.dispatchShortcut(event, { inEditor: true })).toBe(false)
  }
  expect(await registry.dispatchShortcut(key(), { inEditor: false })).toBe(false)
  expect(run).not.toHaveBeenCalled()
  const event = key()
  const pending = registry.dispatchShortcut(event, { inEditor: true })
  expect(event.defaultPrevented).toBe(true)
  expect(run).toHaveBeenCalledOnce()
  finish()
  expect(await pending).toBe(true)
})

it('Docs document shortcuts remain available outside the editing surface', async () => {
  const run = vi.fn()
  const registry = createCommandRegistry([
    {
      id: 'print',
      labelKey: 'appPrintTitle',
      group: 'file',
      scope: 'document',
      shortcuts: [{ code: 'KeyP', modifier: 'mod' }],
      run,
    },
  ])
  const event = new KeyboardEvent('keydown', {
    code: 'KeyP',
    ctrlKey: true,
    cancelable: true,
  })
  expect(await registry.dispatchShortcut(event, { inEditor: false })).toBe(true)
  expect(event.defaultPrevented).toBe(true)
  expect(run).toHaveBeenCalledOnce()
  expect(registry.state('print').checked).toBeUndefined()
})
