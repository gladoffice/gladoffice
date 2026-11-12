// SPDX-License-Identifier: Apache-2.0
// Artboard settings, the transform layout and Add stroke (docs/spec/svg-editor.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import { NO_BACKGROUND } from '../../model/background'
import { Editor, editorContext } from '../../store/editor.svelte'
import PropertiesPanel from './PropertiesPanel.svelte'

afterEach(() => document.body.replaceChildren())

function setup() {
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({ bones: [], nodes: [rect('card', { x: 10, y: 20 })] }),
    true,
  )
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  const number = (name: string) => view.getByRole('spinbutton', { name }) as HTMLInputElement
  const type = (input: HTMLInputElement, value: string, focus = true) => {
    if (focus) fireEvent.focus(input)
    input.value = value
    fireEvent.input(input)
    flushSync()
  }
  return { editor, view, number, type }
}

describe('Properties', () => {
  it('with nothing selected Properties edits the artboard size and background in undoable steps', () => {
    const { editor, view, number, type } = setup()
    expect(view.queryByText('No selection')).toBeNull()
    expect(view.getByRole('heading', { name: 'Artboard' })).toBeTruthy()
    expect(number('Width').value).toBe('800')
    expect(number('Height').value).toBe('600')

    // typing one value is one step
    type(number('Width'), '1')
    type(number('Width'), '12', false)
    type(number('Width'), '120', false)
    expect(editor.document.project.width).toBe(120)
    type(number('Height'), '90')
    expect(editor.document.project.height).toBe(90)
    editor.document.undo()
    expect(editor.document.project.height).toBe(600)
    editor.document.undo()
    expect(editor.document.project.width).toBe(800)
    flushSync()

    // Background: a colour or None, nothing else
    view.getByRole('button', { name: 'Edit Background' }).click()
    flushSync()
    const kinds = view.getByRole('group', { name: 'Background paint type' })
    expect([...kinds.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      'None',
      'Solid',
    ])
    ;[...kinds.querySelectorAll('button')][0].click()
    flushSync()
    expect(editor.document.project.background).toBe(NO_BACKGROUND)
    editor.document.undo()
    expect(editor.document.project.background).toBe('#ffffff')

    // selecting a layer shows its properties instead
    editor.selection.select(['card'])
    flushSync()
    expect(view.queryByRole('heading', { name: 'Artboard' })).toBeNull()
  })

  it('the transform section shows full labels with Skew and Scale under More', () => {
    const { editor, view, number } = setup()
    editor.selection.select(['card'])
    flushSync()
    for (const name of ['X', 'Y', 'W', 'H', 'Rotation']) expect(number(name)).toBeTruthy()
    const more = view.container.querySelector('details.transform-more') as HTMLDetailsElement
    expect(more.open).toBe(false)
    expect(more.querySelector('summary')?.textContent).toBe('More')
    for (const name of ['Skew', 'Scale X', 'Scale Y']) {
      expect(more.contains(number(name))).toBe(true)
    }
    expect(more.contains(view.getByRole('spinbutton', { name: 'Anchor X' }))).toBe(true)
    // no symbols or cut words
    expect(view.container.textContent).not.toMatch(/∠|\bSk\b|\bSx\b|\bSy\b/)
  })

  it('Add stroke gives a dark stroke', () => {
    const { editor, view } = setup()
    editor.selection.select(['card'])
    flushSync()
    view.getByRole('button', { name: 'Add stroke' }).click()
    flushSync()
    expect(editor.document.project.nodes.card.stroke?.paint).toEqual({
      kind: 'solid',
      color: '#171a21',
    })
  })
})
