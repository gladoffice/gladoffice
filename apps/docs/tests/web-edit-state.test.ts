// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, Node } from '@tiptap/core'
import {
  dropActiveSubEditor,
  getActiveSubEditor,
  setActiveSubEditor,
} from '@gladoffice/docs-core/editor/active-editor'
import { installEditState } from '../src/web/edit-state'

type Scope = Window & { gladofficeWeb?: { isEditing?: () => boolean; snapshots?: boolean } }
const scope = window as Scope
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

function subEditor() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      Node.create({ name: 'doc', topNode: true, content: 'text*' }),
      Node.create({ name: 'text' }),
    ],
  })
  cleanups.push(() => editor.destroy())
  return editor
}

it('Docs recovery waits while a header, footer or text box is edited in place', () => {
  scope.gladofficeWeb = { snapshots: true }
  cleanups.push(() => delete scope.gladofficeWeb)
  const finished = vi.fn()
  window.addEventListener('gladoffice-edit-finished', finished)
  cleanups.push(() => window.removeEventListener('gladoffice-edit-finished', finished))
  const uninstall = installEditState(scope)
  expect(scope.gladofficeWeb?.snapshots).toBe(true)
  expect(scope.gladofficeWeb?.isEditing?.()).toBe(false)

  const header = subEditor()
  setActiveSubEditor(header)
  expect(scope.gladofficeWeb?.isEditing?.()).toBe(true)
  expect(finished).not.toHaveBeenCalled()
  dropActiveSubEditor(header)
  expect(getActiveSubEditor()).toBeNull()
  expect(scope.gladofficeWeb?.isEditing?.()).toBe(false)
  expect(finished).toHaveBeenCalledTimes(1)

  // Returning to the body text also ends the in-place edit.
  setActiveSubEditor(header)
  setActiveSubEditor(null)
  expect(finished).toHaveBeenCalledTimes(2)

  uninstall()
  expect(scope.gladofficeWeb).toEqual({ snapshots: true })
  setActiveSubEditor(header)
  setActiveSubEditor(null)
  expect(finished).toHaveBeenCalledTimes(2)
})
