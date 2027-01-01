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

  it('a click selects a layer and Shift- or Ctrl-click adds it or takes it out', () => {
    const { editor, row } = setup()
    fireEvent.click(row('a'))
    expect(editor.selection.selectedIds).toEqual(['a'])
    fireEvent.click(row('b'), { shiftKey: true })
    expect(editor.selection.selectedIds).toEqual(['a', 'b'])
    fireEvent.click(row('a'), { shiftKey: true })
    expect(editor.selection.selectedIds).toEqual(['b'])
    fireEvent.click(row('a'), { ctrlKey: true })
    expect(editor.selection.selectedIds).toEqual(['b', 'a'])
    fireEvent.click(row('b'), { metaKey: true })
    expect(editor.selection.selectedIds).toEqual(['a'])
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

  it('a long layer list makes only the rows in view, and keeps the one with the focus or the drag', async () => {
    const ids = Array.from({ length: 3000 }, (_, i) => `n${i}`)
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({
        bones: [],
        nodes: [...ids.map((id) => rect(id, {})), group('g', ids.slice(0, 1000), {})],
      }),
      true,
    )
    const view = render(LayersPanel, { context: editorContext(editor) })
    const panel = view.container.querySelector<HTMLElement>('.layers-panel')!
    const rows = () => [...view.container.querySelectorAll<HTMLElement>('.layer-row')]
    const names = () => rows().map((row) => row.querySelector('.layer-name')!.textContent)
    const scrollTo = async (row: number) => {
      panel.scrollTop = row * 30
      fireEvent.scroll(panel)
      await tick()
    }
    // the top row is the last layer: the group, then its children, topmost first
    expect(names().slice(0, 3)).toEqual(['g', 'n999', 'n998'])
    expect(rows().length).toBeLessThan(60)
    view.getByRole('button', { name: 'n998' }).focus()
    await scrollTo(2000)
    expect(rows().length).toBeLessThan(60)
    expect(names()).toContain('n2000')
    // the row with the focus, and the two Tab goes to from it
    expect(names().slice(0, 3)).toEqual(['n999', 'n998', 'n997'])
    expect(document.activeElement!.textContent).toBe('n998')
    // what is not drawn takes its room: the group's row, then those up to the next one drawn
    const next = 4000 - Number(names()[3]!.slice(1))
    expect(rows()[0]!.style.marginTop).toBe('30px')
    expect(rows()[3]!.style.marginTop).toBe(`${(next - 4) * 30}px`)
    view.getByRole('button', { name: 'n998' }).blur()
    await tick()
    expect(names()).not.toContain('n998')
    fireEvent.dragStart(rows().at(-1)!, transfer())
    const dragged = names().at(-1)!
    await scrollTo(0)
    expect(names()).toContain(dragged)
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
