// SPDX-License-Identifier: Apache-2.0
// The Layers panel's row controls, each checked by the document it leaves
// (docs/spec/svg-editor.md, Layers; docs/testing/coverage/svg.json).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { group, makeProject, rect } from '../../bones/testing'
import { mountApp, stubCanvasLayout } from '../../hooks/test/app-testing'
import { Editor, editorContext } from '../../store/editor.svelte'
import LayersPanel from './LayersPanel.svelte'

afterEach(() => document.body.replaceChildren())

function setup() {
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({
      bones: [],
      nodes: [rect('a', {}), rect('b', {}), rect('c', {}), group('g', ['c'], {})],
    }),
    true,
  )
  const view = render(LayersPanel, { context: editorContext(editor) })
  const row = (name: string) =>
    [...view.container.querySelectorAll<HTMLElement>('.layer-row')].find(
      (element) => element.querySelector('.layer-name')?.textContent?.trim() === name,
    )!
  const project = () => editor.document.project
  return { editor, view, row, project }
}

/** A drag event's data, as a browser hands it to the handlers. */
const transfer = () => ({ dataTransfer: { setData() {}, effectAllowed: '', dropEffect: '' } })

describe('Layers panel edits', () => {
  it('Delete on a row keeps the keys: the focus goes to the next row, after the last to the canvas', async () => {
    stubCanvasLayout()
    const { view, viewport, key, project } = mountApp()
    view.getByRole('tab', { name: 'Layers' }).click()
    const name = (text: string) =>
      [...view.container.querySelectorAll<HTMLElement>('button.layer-name')].find(
        (button) => button.textContent === text,
      )!
    await vi.waitFor(() => expect(name('b')).toBeDefined())
    const pressed = (init: KeyboardEventInit) => key(init, document.activeElement!)
    const remove = (text: string) => {
      name(text).focus()
      name(text).click()
      flushSync()
      pressed({ key: 'Delete' })
    }
    remove('b')
    await vi.waitFor(() => expect(document.activeElement).toBe(name('a')))
    remove('a')
    await vi.waitFor(() => expect(document.activeElement).toBe(viewport))
    pressed({ key: 'z', ctrlKey: true })
    pressed({ key: 'z', ctrlKey: true })
    expect(project().rootIds).toEqual(['a', 'b'])
    vi.restoreAllMocks()
  })

  it('a click selects a layer and Shift-click adds it or takes it out', () => {
    const { editor, row } = setup()
    fireEvent.click(row('a'))
    expect(editor.selection.selectedIds).toEqual(['a'])
    fireEvent.click(row('b'), { shiftKey: true })
    expect(editor.selection.selectedIds).toEqual(['a', 'b'])
    fireEvent.click(row('a'), { shiftKey: true })
    expect(editor.selection.selectedIds).toEqual(['b'])
  })

  it('a double-click renames the layer on Enter, as one undo step; Escape keeps the name', async () => {
    const { editor, view, row, project } = setup()
    fireEvent.dblClick(row('a'))
    flushSync()
    const input = view.getByRole('textbox', { name: 'Layer name' }) as HTMLInputElement
    input.value = '  Logo  '
    fireEvent.input(input)
    // a key press is a later task than the typing it follows
    await tick()
    // an input method's Escape cancels its conversion, not the rename
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 })
    flushSync()
    expect(view.queryByRole('textbox', { name: 'Layer name' })).toBe(input)
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.blur(input)
    flushSync()
    expect(project().nodes.a!.name).toBe('Logo')
    fireEvent.dblClick(row('Logo'))
    flushSync()
    const again = view.getByRole('textbox', { name: 'Layer name' }) as HTMLInputElement
    again.value = 'Other'
    fireEvent.input(again)
    await tick()
    fireEvent.keyDown(again, { key: 'Escape' })
    flushSync()
    expect(project().nodes.a!.name).toBe('Logo')
    editor.document.undo()
    expect(project().nodes.a!.name).toBe('a')
  })

  it('the eye hides and shows a layer, the lock locks and unlocks it, each undoable', () => {
    const { editor, view, project } = setup()
    view.getByRole('button', { name: 'Hide a' }).click()
    flushSync()
    expect(project().nodes.a!.visible).toBe(false)
    view.getByRole('button', { name: 'Show a' }).click()
    flushSync()
    expect(project().nodes.a!.visible).toBe(true)
    view.getByRole('button', { name: 'Lock b' }).click()
    flushSync()
    expect(project().nodes.b!.locked).toBe(true)
    view.getByRole('button', { name: 'Unlock b' }).click()
    flushSync()
    expect(project().nodes.b!.locked).toBe(false)
    editor.document.undo()
    expect(project().nodes.b!.locked).toBe(true)
    // neither button selects the layer
    expect(editor.selection.selectedIds).toEqual([])
  })

  it("a group's disclosure hides and shows its children's rows", () => {
    const { view, row } = setup()
    expect(row('c')).toBeDefined()
    view.getByRole('button', { name: 'Collapse g' }).click()
    flushSync()
    expect(row('c')).toBeUndefined()
    view.getByRole('button', { name: 'Expand g' }).click()
    flushSync()
    expect(row('c')).toBeDefined()
  })

  it('dragging a layer onto a group moves it inside, as one undo step', () => {
    const { editor, row, project } = setup()
    fireEvent.dragStart(row('a'), transfer())
    fireEvent.dragOver(row('g'), transfer())
    fireEvent.drop(row('g'), transfer())
    flushSync()
    const g = project().nodes.g!
    expect(g.type === 'group' && g.children).toEqual(['c', 'a'])
    expect(project().rootIds).toEqual(['b', 'g'])
    expect(editor.selection.selectedIds).toEqual(['a'])
    editor.document.undo()
    expect(project().rootIds).toEqual(['a', 'b', 'g'])
  })
})
