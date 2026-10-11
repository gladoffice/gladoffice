// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import type { DesktopApi } from '@gladoffice/docs-core/shared/ipc'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor, notifySubEditorState } from '@gladoffice/docs-core/editor/active-editor'
import { setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'

vi.mock('react', () => {
  throw new Error('The native Docs root must not import React')
})
const cleanups: (() => Promise<void>)[] = []
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  })
  setModuleLang('en')
  localStorage.clear()
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new EventTarget(), {
      status: 'loaded',
      ready: Promise.resolve(),
      check: () => true,
    }),
  })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
async function ui(aiAvailable = false) {
  const onDirty = vi.fn()
  const openNewTab = vi.fn(async () => {})
  const openDocx = vi.fn(async () => null)
  const saveDocxNew = vi.fn(async () => ({ ok: false as const }))
  const saveDocxAs = vi.fn(async () => ({ ok: false as const }))
  const requestSave = vi.fn()
  const api = new Proxy(
    {
      consumePendingOpenDocx: async () => null,
      consumeNewBlankDoc: async () => true,
      consumeAiDocContent: async () => null,
      getSystemLocale: async () => 'en',
      getRecentFiles: async () => [],
      openDocx,
      openNewTab,
      saveDocxNew,
      saveDocxAs,
    } as unknown as DesktopApi,
    {
      get(target, key) {
        if (key in target) return Reflect.get(target, key)
        if (String(key).startsWith('on')) return () => () => {}
        return vi.fn(async () => null)
      },
    },
  )
  const target = document.body.appendChild(document.createElement('div'))
  let controller!: DocumentController
  const instance = mount(Docs, {
    target,
    props: {
      host: api,
      lang: 'en',
      aiAvailable,
      onReady: (value: DocumentController) => {
        controller = value
      },
      webHost: {
        register: () => () => {},
        onDirty,
        pickComparisonFile: async () => null,
        requestSave,
      },
    },
  })
  const dispose = async () => {
    await unmount(instance)
    target.remove()
  }
  cleanups.push(dispose)
  flushSync()
  await vi.waitFor(() => expect(controller.sections.length, controller.status).toBeGreaterThan(0))
  flushSync()
  function key(code: string, value: string, extra: KeyboardEventInit = {}) {
    controller.editor.view.dom.focus()
    const event = new KeyboardEvent('keydown', {
      code,
      key: value,
      bubbles: true,
      cancelable: true,
      ...extra,
    })
    controller.editor.view.dom.dispatchEvent(event)
    flushSync()
    return event
  }
  return {
    target,
    controller,
    key,
    openDocx,
    openNewTab,
    saveDocxNew,
    saveDocxAs,
    requestSave,
    onDirty,
    dispose,
  }
}
it('Docs Svelte root quick access undo and redo reflect the live history', async () => {
  const { target, controller } = await ui()
  const button = (key: 'appUndo' | 'appRedo') =>
    target.querySelector<HTMLButtonElement>(`button[aria-label="${translate('en', key)}"]`)!
  expect(button('appUndo').disabled).toBe(true)
  expect(button('appRedo').disabled).toBe(true)
  controller.editor.commands.insertContent('Undoable root edit')
  flushSync()
  expect(button('appUndo').disabled).toBe(false)
  button('appUndo').click()
  flushSync()
  expect(controller.editor.getText()).not.toContain('Undoable root edit')
  expect(button('appRedo').disabled).toBe(false)
  button('appRedo').click()
  flushSync()
  expect(controller.editor.getText()).toContain('Undoable root edit')
})
it('Docs Svelte root dispatches Save Save As and Open shortcuts to its own host', async () => {
  const { controller, key, openDocx, saveDocxNew, saveDocxAs, requestSave } = await ui()
  controller.editor.commands.insertContent('Save shortcut')
  expect(key('KeyS', 's', { ctrlKey: true }).defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(requestSave).toHaveBeenLastCalledWith(false))
  expect(key('KeyS', 's', { ctrlKey: true, shiftKey: true }).defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(requestSave).toHaveBeenLastCalledWith(true))
  // the browser shell captures the document itself; Docs builds no bytes for it
  expect(saveDocxNew).not.toHaveBeenCalled()
  expect(saveDocxAs).not.toHaveBeenCalled()
  expect(key('KeyO', 'o', { ctrlKey: true }).defaultPrevented).toBe(true)
  await vi.waitFor(() => expect(openDocx).toHaveBeenCalledTimes(1))
})
it('Docs Svelte root dispatches note comment date time and formatting mark shortcuts', async () => {
  const { controller, key } = await ui()
  controller.editor.commands.insertContent('Review target')
  key('KeyF', 'f', { ctrlKey: true, altKey: true })
  expect(controller.notePrompt?.kind).toBe('footnote')
  controller.setNotePrompt(null)
  flushSync()
  key('KeyD', 'd', { ctrlKey: true, altKey: true })
  expect(controller.notePrompt?.kind).toBe('endnote')
  controller.setNotePrompt(null)
  flushSync()
  controller.editor.commands.selectAll()
  key('KeyA', 'a', { ctrlKey: true, altKey: true })
  expect(controller.showComments).toBe(true)
  expect(controller.commentComposing).toBe(true)
  controller.cancelNewComment()
  controller.editor.commands.setTextSelection(controller.editor.state.doc.content.size - 1)
  key('KeyD', 'D', { altKey: true, shiftKey: true })
  key('KeyT', 'T', { altKey: true, shiftKey: true })
  expect(JSON.stringify(controller.editor.getJSON())).toContain('DATE')
  expect(JSON.stringify(controller.editor.getJSON())).toContain('TIME')
  key('Digit8', '*', { ctrlKey: true, shiftKey: true })
  expect(controller.showMarks).toBe(true)
})
it('Docs Svelte root releases its editor and ignores keyboard events after disposal', async () => {
  const { controller, key, openDocx, dispose } = await ui()
  const editor = controller.editor
  const destroyed = vi.fn()
  editor.on('destroy', destroyed)
  key('KeyO', 'o', { ctrlKey: true })
  await vi.waitFor(() => expect(openDocx).toHaveBeenCalledTimes(1))
  await dispose()
  cleanups.pop()
  expect(destroyed).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', key: 'o', ctrlKey: true }))
  expect(openDocx).toHaveBeenCalledTimes(1)
})
it('Docs Svelte root retains direct print preview and the complete migrated control surface', async () => {
  const { target, controller } = await ui()
  expect(target.querySelector('.ribbon')).not.toBeNull()
  expect(target.querySelector('.ProseMirror')).not.toBeNull()
  controller.setShowPagePreview(true)
  flushSync()
  expect(target.querySelector('.app > .pagination-preview')).not.toBeNull()
})

it('Docs runtime import graph is free of React and global host registries', async () => {
  const { target } = await ui()
  expect(target.querySelector('[data-docs-root="svelte"]')).not.toBeNull()
  expect((window as unknown as Record<string, unknown>).__gladofficeDocs).toBeUndefined()
  expect((window as unknown as Record<string, unknown>).__gladofficeDocs).toBeUndefined()
})
it('Docs Svelte root sends shortcuts only to the focused document host', async () => {
  const first = await ui()
  const second = await ui()
  first.key('KeyO', 'o', { ctrlKey: true })
  await vi.waitFor(() => expect(first.openDocx).toHaveBeenCalledTimes(1))
  expect(second.openDocx).not.toHaveBeenCalled()
  second.key('KeyO', 'o', { ctrlKey: true })
  await vi.waitFor(() => expect(second.openDocx).toHaveBeenCalledTimes(1))
  expect(first.openDocx).toHaveBeenCalledTimes(1)
})

it('Docs Svelte root opens the same document path from View New Tab', async () => {
  const { controller, target, openNewTab } = await ui()
  controller.setDoc({ ...controller.doc!, filePath: 'current-document.docx' })
  flushSync()
  target.querySelector<HTMLButtonElement>('[data-ribbon-tab="view"]')!.click()
  flushSync()
  const button = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === translate('en', 'ribbonNewTab'),
  )!
  button.click()
  expect(openNewTab).toHaveBeenCalledExactlyOnceWith('current-document.docx')
})

it('Docs Svelte root refreshes comment availability and navigation after editor transactions', async () => {
  const { controller, target } = await ui()
  target.querySelector<HTMLButtonElement>('[data-ribbon-tab="review"]')!.click()
  flushSync()
  const newComment = () =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === translate('en', 'ribbonNewComment'),
    )!
  expect(newComment().disabled).toBe(true)
  controller.editor.commands.insertContent('Comment selection')
  controller.editor.commands.selectAll()
  flushSync()
  expect(newComment().disabled).toBe(false)
  controller.setShowNav(true)
  flushSync()
  controller.editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docHeading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: 'Live navigation heading' }],
      },
    ],
  })
  flushSync()
  expect(target.querySelector('.nav-pane')?.textContent).toContain('Live navigation heading')
})
it('Docs Svelte root enables insertion dialogs before a formatting dialog has opened', async () => {
  const { controller, target, key } = await ui()
  controller.editor.commands.insertContent('Link target')
  key('KeyK', 'k', { ctrlKey: true })
  const input =
    target.querySelector<HTMLInputElement>('.modal input[type="url"]') ??
    [...target.querySelectorAll<HTMLInputElement>('.modal input')].at(-1)!
  expect(input.disabled).toBe(false)
  input.value = 'https://example.test'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(target.querySelector<HTMLButtonElement>('.modal .btn-primary')?.disabled).toBe(false)
  controller.setShowLinkModal(false)
  controller.setShowTableModal(true)
  flushSync()
  expect(target.querySelector<HTMLButtonElement>('.modal .btn-primary')?.disabled).toBe(false)
})
it('Docs Svelte root scopes zoom wheel events to the owning document', async () => {
  const first = await ui()
  const second = await ui()
  const initial = second.controller.zoom
  first.target
    .querySelector('.editor-scroll')!
    .dispatchEvent(
      new WheelEvent('wheel', { ctrlKey: true, deltaY: -120, bubbles: true, cancelable: true }),
    )
  flushSync()
  expect(first.controller.zoom).toBeGreaterThan(initial)
  expect(second.controller.zoom).toBe(initial)
})

it('Docs saved baseline includes an uncommitted subeditor draft and its undo', async () => {
  const { controller, target } = await ui()
  const saved = await controller.serializeDocument()
  controller.adoptSavedFile({ ...saved, id: 'saved.docx' })
  const sub = new Editor({
    element: target.querySelector('.app')!.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: '<p>Header draft</p>',
  })
  sub.on('transaction', ({ transaction }) => notifySubEditorState(transaction.docChanged))
  setActiveSubEditor(sub)
  cleanups.unshift(async () => {
    setActiveSubEditor(null)
    sub.destroy()
  })
  sub.commands.insertContent(' changed')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  expect(target.querySelector<HTMLButtonElement>('.qa-btn')?.disabled).toBe(false)
  sub.commands.undo()
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(target.querySelector<HTMLButtonElement>('.qa-btn')?.disabled).toBe(true)
})

it('Docs root shortcuts preserve composing text and alignment', async () => {
  const { controller, key } = await ui()
  controller.editor.commands.insertContent('Composing paragraph')
  const before = controller.editor.state.doc
  const selection = controller.editor.state.selection
  const event = key('KeyE', 'e', { ctrlKey: true, isComposing: true })
  expect(controller.editor.state.doc.eq(before)).toBe(true)
  expect(controller.editor.state.selection.eq(selection)).toBe(true)
  expect(event.defaultPrevented).toBe(false)
})
it('Docs proofreading refuses read mode before confirmation or an AI preset', async () => {
  const { controller, key } = await ui(true)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const launch = vi.fn(() => true)
  controller.setAgentLauncher(launch)
  const retained = controller.runAiProofread
  controller.setReadMode(true)
  retained()
  flushSync()
  key('F7', 'F7')
  expect(confirm).not.toHaveBeenCalled()
  expect(launch).not.toHaveBeenCalled()
  controller.setReadMode(false)
  flushSync()
  key('F7', 'F7', { isComposing: true })
  expect(confirm).not.toHaveBeenCalled()
  key('F7', 'F7')
  expect(confirm).toHaveBeenCalledOnce()
  expect(launch).not.toHaveBeenCalled()
})
