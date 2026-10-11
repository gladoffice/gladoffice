// SPDX-License-Identifier: Apache-2.0
import { afterAll, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { parseDocx } from '@gladoffice/docx-engine'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const restorePlatform = vi.hoisted(() => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'platform')
  Object.defineProperty(navigator, 'platform', { configurable: true, value: 'Linux x86_64' })
  return () => {
    if (descriptor) Object.defineProperty(navigator, 'platform', descriptor)
    else Reflect.deleteProperty(navigator, 'platform')
  }
})
afterAll(restorePlatform)
vi.mock('react', () => {
  throw new Error('Native retirement dispatch must not import React')
})

it('Docs native Ctrl+Y redoes the undone edit without changing its content', async () => {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.insertContent('Redo keyboard target')
  const edited = editor.getJSON()
  expect(view.key('KeyZ', 'z', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(editor.getText()).toBe('')
  expect(view.key('KeyY', 'y', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(editor.getJSON()).toEqual(edited)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getText()).toBe('')
})

it('Docs native Ctrl+Y respects read mode and form-field ownership', async () => {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.insertContent('Pending redo')
  editor.commands.undo()
  const before = editor.getJSON()
  const font = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  expect(view.key('KeyY', 'y', { ctrlKey: true }, font).defaultPrevented).toBe(false)
  expect(editor.getJSON()).toEqual(before)
  view.controller.setReadMode(true)
  flushSync()
  view.key('KeyY', 'y', { ctrlKey: true })
  expect(editor.getJSON()).toEqual(before)
  view.controller.setReadMode(false)
  flushSync()
  expect(view.key('KeyY', 'y', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(editor.getText()).toBe('Pending redo')
})

it('Docs native Save reports successful persistence in the visible status', async () => {
  const view = await nativeRetirementDocs({ desktop: true })
  const editor = view.controller.editor
  editor.commands.insertContent('Persisted status target')
  const before = editor.getJSON()
  view.key('KeyS', 's', { ctrlKey: true })
  await vi.waitFor(() => {
    expect(view.saveNew).toHaveBeenCalledOnce()
    expect(view.target.querySelector('.status-msg')?.textContent).toContain(
      translate('en', 'appSaved'),
    )
  })
  expect(view.controller.status).toBe(translate('en', 'appSaved'))
  expect(view.controller.hasUnsavedChanges).toBe(false)
  expect(view.controller.doc?.fileName).toBe('Saved.docx')
  expect(editor.getJSON()).toEqual(before)
  const parsed = await parseDocx(new Uint8Array(view.saveNew.mock.calls[0][1]))
  expect(parsed.blocks.flatMap((block) => block.runs?.map((run) => run.text) ?? []).join('')).toBe(
    'Persisted status target',
  )
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getText()).toBe('')
})

it.each(['returned failure', 'thrown failure'] as const)(
  'Docs native Save reports host failures without losing dirty content or undo: %s',
  async (failure) => {
    const view = await nativeRetirementDocs({ desktop: true })
    if (failure === 'returned failure')
      view.saveNew.mockResolvedValueOnce({ ok: false, error: 'Storage unavailable' })
    else view.saveNew.mockRejectedValueOnce(new Error('Storage unavailable'))
    const editor = view.controller.editor
    editor.commands.insertContent('Unsaved status target')
    const before = editor.getJSON()
    view.key('KeyS', 's', { ctrlKey: true })
    await vi.waitFor(() => {
      expect(view.saveNew).toHaveBeenCalledOnce()
      expect(view.target.querySelector('.status-msg')?.textContent).toContain('Storage unavailable')
    })
    expect(view.controller.status).toContain('Storage unavailable')
    expect(view.controller.status).not.toBe(translate('en', 'appSaved'))
    expect(view.controller.hasUnsavedChanges).toBe(true)
    expect(editor.getJSON()).toEqual(before)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getText()).toBe('')
  },
)
