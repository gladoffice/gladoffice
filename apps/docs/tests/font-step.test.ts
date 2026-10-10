// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createFontStepper } from '../src/renderer/font-step'

vi.mock('react', () => {
  throw new Error('Font steps must not load React')
})
const editors: Editor[] = []
const cleanup: (() => void)[] = []
beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose()
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  vi.useRealTimers()
})

function makeEditor() {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            {
              type: 'text',
              text: 'Original',
              marks: [{ type: 'docTextStyle', attrs: { sizeHalfPoints: 24 } }],
            },
          ],
        },
      ],
    },
  })
  editors.push(editor)
  editor.commands.setTextSelection({ from: 1, to: 5 })
  return editor
}

function setup() {
  const editor = makeEditor()
  let target = editor
  let editable = true
  const stepper = createFontStepper({
    target: () => target,
    canEdit: () => editable && target.isEditable,
    size: () => Number(target.getAttributes('docTextStyle').sizeHalfPoints) / 2 || 12,
  })
  cleanup.push(stepper.dispose)
  return {
    editor,
    stepper,
    target: (value: Editor) => {
      target = value
    },
    editable: (value: boolean) => {
      editable = value
    },
  }
}

it('Docs font steps coalesce rapid changes and remain undoable', () => {
  const { editor, stepper } = setup()
  const original = editor.getJSON()
  const sizes: number[] = []
  editor.on('update', () => sizes.push(editor.getAttributes('docTextStyle').sizeHalfPoints))
  stepper.step((size) => size + 1)
  expect(sizes).toEqual([26])
  stepper.step((size) => size + 1)
  stepper.step((size) => size + 1)
  expect(sizes).toEqual([26])
  vi.advanceTimersByTime(300)
  expect(sizes).toEqual([26, 30])
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(26)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(original)
})

it.each(['selection', 'marks', 'document', 'target'] as const)(
  'Docs font steps cancel stale selection, marks, document and target changes (%s)',
  (change) => {
    const { editor, stepper, target } = setup()
    if (change === 'marks') editor.commands.setTextSelection(3)
    stepper.step((size) => size + 1)
    stepper.step((size) => size + 1)
    if (change === 'selection') editor.commands.setTextSelection(7)
    if (change === 'marks') editor.commands.setMark('docTextStyle', { sizeHalfPoints: 40 })
    if (change === 'document') editor.commands.undo()
    if (change === 'target') target(makeEditor())
    const doc = editor.getJSON()
    const marks = editor.state.storedMarks
    vi.advanceTimersByTime(300)
    expect(editor.getJSON()).toEqual(doc)
    expect(editor.state.storedMarks).toEqual(marks)
  },
)

it.each(['permission', 'read-only', 'destroy', 'dispose'] as const)(
  'Docs font steps respect read-only state and dispose pending work (%s)',
  (change) => {
    const { editor, stepper, editable } = setup()
    stepper.step((size) => size + 1)
    stepper.step((size) => size + 1)
    const updates = vi.fn()
    editor.on('update', updates)
    if (change === 'permission') editable(false)
    if (change === 'read-only') editor.setEditable(false)
    if (change === 'destroy') editor.destroy()
    if (change === 'dispose') stepper.dispose()
    updates.mockClear()
    vi.advanceTimersByTime(300)
    expect(updates).not.toHaveBeenCalled()
    expect(stepper.step((size) => size + 1)).toBe(false)
  },
)

it('Docs font steps restart from the new selection after an abandoned burst', () => {
  const { editor, stepper } = setup()
  stepper.step((size) => size + 1)
  stepper.step((size) => size + 1)
  editor.commands.setTextSelection(7)
  expect(stepper.step((size) => size + 1)).toBe(true)
  expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(26)
  vi.advanceTimersByTime(300)
  expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(26)
})
