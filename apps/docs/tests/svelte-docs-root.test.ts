// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  setActiveSubEditor,
  notifySubEditorState,
} from '@gladoffice/docs-core/editor/active-editor'
import { setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import { platform } from '@gladoffice/platform'
import Docs from '../src/web-svelte/Docs.svelte'
import type { DocumentController } from '../src/renderer/document-controller.svelte'
import { docsOpened, testHost } from './helpers/docs-host'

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
  const api = testHost()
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
    },
  })
  const dispose = async () => {
    await unmount(instance)
    target.remove()
  }
  cleanups.push(dispose)
  flushSync()
  await docsOpened(controller)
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
    openCopy: api.openCopy,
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
  const { controller, key, dispose } = await ui()
  const editor = controller.editor
  const destroyed = vi.fn()
  editor.on('destroy', destroyed)
  key('KeyF', 'f', { ctrlKey: true })
  expect(controller.showFind).toBe(true)
  controller.setShowFind(false)
  await dispose()
  cleanups.pop()
  expect(destroyed).toHaveBeenCalledTimes(1)
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', ctrlKey: true }))
  expect(controller.showFind).toBe(false)
})
it('Docs Svelte root retains direct print preview and the complete migrated control surface', async () => {
  const { target, controller } = await ui()
  expect(target.querySelector('.ribbon')).not.toBeNull()
  expect(target.querySelector('.ProseMirror')).not.toBeNull()
  controller.setShowPagePreview(true)
  flushSync()
  expect(target.querySelector('.app > .pagination-preview')).not.toBeNull()
})

it('Docs runtime import graph is free of React and releases its automation hook', async () => {
  const { target, controller, dispose } = await ui()
  expect(target.querySelector('[data-docs-root="svelte"]')).not.toBeNull()
  const hook = () =>
    (window as unknown as { __gladofficeDocs?: { editor: unknown } }).__gladofficeDocs
  expect(hook()?.editor).toBe(controller.editor)
  await dispose()
  cleanups.pop()
  expect(hook()).toBeUndefined()
})
it('Docs Svelte root sends shortcuts only to the focused document host', async () => {
  const first = await ui()
  const second = await ui()
  first.key('KeyF', 'f', { ctrlKey: true })
  expect(first.controller.showFind).toBe(true)
  expect(second.controller.showFind).toBe(false)
  first.controller.setShowFind(false)
  second.key('KeyF', 'f', { ctrlKey: true })
  expect(second.controller.showFind).toBe(true)
  expect(first.controller.showFind).toBe(false)
})

it('Docs Svelte root takes a shortcut pressed with nothing focused after a press on its chrome', async () => {
  // Safari focuses no button on a click: the key then goes to the page's body
  const first = await ui()
  const second = await ui()
  const find = () =>
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'KeyF', key: 'f', ctrlKey: true, bubbles: true }),
    )
  const pressed = first.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="view"]')!
  pressed.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  ;(document.activeElement as HTMLElement | null)?.blur()
  find()
  expect(first.controller.showFind).toBe(true)
  expect(second.controller.showFind).toBe(false)
  first.controller.setShowFind(false)
  // a press beside every document leaves the page's keys alone
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  find()
  expect(first.controller.showFind).toBe(false)
})

it('Docs Svelte root opens the same document again from View New Tab', async () => {
  const { target, openCopy } = await ui()
  target.querySelector<HTMLButtonElement>('[data-ribbon-tab="view"]')!.click()
  flushSync()
  const button = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === translate('en', 'ribbonNewTab'),
  )!
  button.click()
  expect(openCopy).toHaveBeenCalledOnce()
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
  expect(
    target.querySelector<HTMLButtonElement>('.modal .gladoffice-dialog-primary')?.disabled,
  ).toBe(false)
  controller.setShowLinkModal(false)
  controller.setShowTableModal(true)
  flushSync()
  expect(
    target.querySelector<HTMLButtonElement>('.modal .gladoffice-dialog-primary')?.disabled,
  ).toBe(false)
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
  controller.adoptSavedFile({ ...saved, id: 'saved.docx' }, { receipt: saved.receipt })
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
  expect(target.querySelector<HTMLButtonElement>('.gladoffice-quick-access-button')?.disabled).toBe(
    false,
  )
  sub.commands.undo()
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(false)
  expect(target.querySelector<HTMLButtonElement>('.gladoffice-quick-access-button')?.disabled).toBe(
    true,
  )
})

it('Docs saved while a subeditor draft holds edits: a later draft edit is dirty, its undo is clean', async () => {
  const { controller, target } = await ui()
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
  sub.commands.insertContent(' typed')
  sub.commands.insertContent(' before save')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  const saved = await controller.serializeDocument()
  controller.adoptSavedFile({ ...saved, id: 'saved.docx' }, { receipt: saved.receipt })
  flushSync()
  // the draft as it was when saved is the clean baseline, before blur commits it
  expect(controller.hasUnsavedChanges).toBe(false)
  // typing right after the save would otherwise join the saved text's undo step
  sub.view.dispatch(closeHistory(sub.state.tr))
  sub.commands.insertContent(' after save')
  flushSync()
  expect(controller.hasUnsavedChanges).toBe(true)
  sub.commands.undo()
  flushSync()
  expect(sub.getText()).toContain('before save')
  expect(controller.hasUnsavedChanges).toBe(false)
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
  const confirm = vi.spyOn(platform.dialogs, 'confirm').mockResolvedValue(false)
  const launch = vi.fn(() => true)
  controller.setAgentLauncher(launch)
  const retained = controller.runAiProofread
  controller.setReadMode(true)
  void retained()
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
  await Promise.resolve()
  expect(launch).not.toHaveBeenCalled()
})
it('Docs split view links never navigate the editor frame', async () => {
  const { target, controller } = await ui()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  controller.editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'site',
            marks: [{ type: 'link', attrs: { href: 'https://example.com/page' } }],
          },
        ],
      },
    ],
  })
  controller.setSplitView(true)
  flushSync()
  const link = await vi.waitFor(() => {
    const a = target.querySelector<HTMLAnchorElement>('.split-doc a[href]')
    expect(a).not.toBeNull()
    return a!
  })
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true })
  link.dispatchEvent(plain)
  expect(plain.defaultPrevented).toBe(true)
  expect(open).not.toHaveBeenCalled()
  const withCtrl = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  link.dispatchEvent(withCtrl)
  expect(withCtrl.defaultPrevented).toBe(true)
  expect(open).toHaveBeenCalledWith('https://example.com/page', '_blank', 'noopener,noreferrer')
})
