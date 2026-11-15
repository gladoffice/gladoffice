// SPDX-License-Identifier: Apache-2.0
import { afterAll, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { closeHistory } from '@tiptap/pm/history'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const restorePlatform = vi.hoisted(() => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'platform')
  Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' })
  return () => {
    if (descriptor) Object.defineProperty(navigator, 'platform', descriptor)
    else Reflect.deleteProperty(navigator, 'platform')
  }
})
afterAll(restorePlatform)
// IS_MAC is read once, when @gladoffice/i18n loads (the setup files load it first)
vi.mock('@gladoffice/i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/i18n')>()),
  IS_MAC: true,
}))
vi.mock('react', () => {
  throw new Error('Native Mac dispatch must not import React')
})

async function formattingTarget() {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [{ type: 'text', text: 'Bold source', marks: [{ type: 'bold' }] }],
      },
      { type: 'docParagraph', content: [{ type: 'text', text: 'Plain target' }] },
    ],
  })
  editor.commands.setTextSelection({ from: 1, to: 12 })
  expect(view.key('KeyC', 'C', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true)
  editor.commands.setTextSelection({ from: 14, to: 26 })
  editor.view.dispatch(closeHistory(editor.state.tr))
  flushSync()
  return view
}

it('Docs native Mac formatting chords preserve text and undo', async () => {
  const view = await formattingTarget()
  const editor = view.controller.editor
  const before = editor.getJSON()
  expect(view.key('KeyV', 'V', { metaKey: true, shiftKey: true }).defaultPrevented).toBe(true)
  expect(editor.getText()).toBe('Bold source\n\nPlain target')
  expect(
    editor.state.doc.child(1).firstChild?.marks.some((mark) => mark.type.name === 'bold'),
  ).toBe(true)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})

it.each(['read mode', 'form field', 'composition'] as const)(
  'Docs native Mac paste formatting respects ownership and permission: %s',
  async (guard) => {
    const view = await formattingTarget()
    const editor = view.controller.editor
    const before = editor.getJSON()
    if (guard === 'read mode') {
      view.controller.setReadMode(true)
      flushSync()
    }
    const target =
      guard === 'form field'
        ? view.target.querySelector<HTMLInputElement>('.rb-font-family')!
        : editor.view.dom
    const event = view.key(
      'KeyV',
      'V',
      { metaKey: true, shiftKey: true, isComposing: guard === 'composition' },
      target,
    )
    // The command registry claims a disabled editor command without executing it.
    expect(event.defaultPrevented).toBe(guard === 'read mode')
    expect(editor.getJSON()).toEqual(before)
  },
)

it('Docs native Mac endnote uses Meta+Alt+E and leaves the Dock chord unclaimed', async () => {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.insertContent('Endnote anchor')
  expect(view.key('KeyE', 'e', { metaKey: true, altKey: true }).defaultPrevented).toBe(true)
  expect(view.controller.notePrompt?.kind).toBe('endnote')
  view.controller.setNotePrompt(null)
  flushSync()
  const before = editor.getJSON()
  expect(view.key('KeyD', 'd', { metaKey: true, altKey: true }).defaultPrevented).toBe(false)
  expect(view.controller.notePrompt).toBeNull()
  expect(editor.getJSON()).toEqual(before)
})
