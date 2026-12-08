// SPDX-License-Identifier: Apache-2.0
// Artboard settings, the transform layout and Add stroke (docs/spec/svg-editor.md).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadLazyParts } from '../../lazy-parts'
import { makeProject, rect } from '../../bones/testing'
import { NO_BACKGROUND } from '../../model/background'
import { createText } from '../../model/factories'
import type { TextNode } from '../../model/types'
import { forAll, SetNodePropsCommand } from '../../store/commands'
import { Editor, editorContext } from '../../store/editor.svelte'
import PropertiesPanel from './PropertiesPanel.svelte'
import { optionLabels, pickOption } from './select-testing'

beforeAll(loadLazyParts)

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function setup() {
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({ bones: [], nodes: [rect('card', { x: 10, y: 20 })] }),
    true,
  )
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  const number = (name: string) => view.getByRole('spinbutton', { name }) as HTMLInputElement
  const type = (input: HTMLInputElement, value: string) => {
    fireEvent.focus(input)
    input.value = value
    fireEvent.input(input)
    // a number field sends its value once it is left
    fireEvent.blur(input)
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

    // typing one value is one step, sent once the field is left
    const width = number('Width')
    fireEvent.focus(width)
    for (const value of ['1', '12', '120']) {
      width.value = value
      fireEvent.input(width)
    }
    expect(editor.document.project.width).toBe(800)
    fireEvent.blur(width)
    flushSync()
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

  it('distribute shows disabled with two layers', () => {
    const editor = new Editor()
    editor.document.replaceProject(
      makeProject({
        bones: [],
        nodes: [rect('a', { x: 0 }), rect('b', { x: 50 }), rect('c', { x: 300 })],
      }),
      true,
    )
    const view = render(PropertiesPanel, { context: editorContext(editor) })
    const distribute = () =>
      ['Distribute horizontally', 'Distribute vertically'].map(
        (name) => view.getByRole('button', { name }) as HTMLButtonElement,
      )
    editor.selection.select(['a', 'b'])
    flushSync()
    expect(distribute().map((button) => button.disabled)).toEqual([true, true])
    editor.selection.select(['a', 'b', 'c'])
    flushSync()
    expect(distribute().map((button) => button.disabled)).toEqual([false, false])
  })

  it('the boolean buttons are disabled with fewer than two shapes and say why', () => {
    const editor = new Editor()
    const label = createText({ id: 'label', text: 'Hi' })
    const shapes = makeProject({ bones: [], nodes: [rect('a', {}), rect('b', { x: 50 })] })
    editor.document.replaceProject(
      { ...shapes, nodes: { ...shapes.nodes, label }, rootIds: ['a', 'b', 'label'] },
      true,
    )
    const view = render(PropertiesPanel, { context: editorContext(editor) })
    const buttons = () =>
      ['Union', 'Subtract', 'Intersect', 'Exclude'].map(
        (name) => view.getByRole('button', { name }) as HTMLButtonElement,
      )
    // a shape and a text: shown, disabled, with the reason
    editor.selection.select(['a', 'label'])
    flushSync()
    for (const button of buttons()) {
      expect(button.disabled).toBe(true)
      expect(button.title).toContain('text, images, lines and groups cannot be combined')
    }
    editor.selection.select(['a', 'b', 'label'])
    flushSync()
    expect(buttons().map((button) => button.disabled)).toEqual([false, false, false, false])
    expect(buttons()[1]!.title).toBe('Subtract: cut the upper shapes from the bottom one')
  })

  it('weight is Regular or Bold and alignment is Left, Center or Right', async () => {
    const { editor, view } = textSetup()
    const weight = () => view.getByRole('combobox', { name: 'Weight' })
    expect(await optionLabels(weight)).toEqual(['Regular', 'Bold'])
    await pickOption(weight, '700')
    expect(label(editor).fontWeight).toBe(700)

    const alignment = view.getByRole('group', { name: 'Alignment' })
    const buttons = [...alignment.querySelectorAll('button')]
    expect(buttons.map((button) => button.textContent)).toEqual(['Left', 'Center', 'Right'])
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true')
    buttons[1].click()
    flushSync()
    expect(label(editor).textAnchor).toBe('middle')
    expect(view.container.querySelector('.text-properties')?.textContent).not.toMatch(
      /Anchor|Start|Middle/,
    )

    // an imported weight shows as its number until changed
    editor.document.execute(SetNodePropsCommand(['label'], forAll({ fontWeight: 600 })))
    flushSync()
    expect((weight() as HTMLButtonElement).value).toBe('600')
    expect(await optionLabels(weight)).toEqual(['Regular', 'Bold', '600'])
  })

  it('the font picker opens above its button when there is more room there', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600)
    const { view } = textSetup()
    const font = view.getByRole('button', { name: 'Font' })
    const at = (top: number) => () => ({ top, bottom: top + 28, height: 28 }) as DOMRect
    // near the bottom of the window: above
    font.getBoundingClientRect = at(500)
    font.click()
    flushSync()
    expect(view.container.querySelector('.font-field-drop')?.classList.contains('is-above')).toBe(
      true,
    )
    font.click()
    flushSync()
    // near the top: below, as before
    font.getBoundingClientRect = at(60)
    font.click()
    flushSync()
    expect(view.container.querySelector('.font-field-drop')?.classList.contains('is-above')).toBe(
      false,
    )
  })

  it('the font button opens the shared font picker and picks a family', async () => {
    const { editor, view } = textSetup()
    const font = view.getByRole('button', { name: 'Font' })
    expect(font.textContent).toContain('Arial')
    font.click()
    flushSync()
    const option = await vi.waitFor(
      () => {
        const found = document.querySelector('[role="option"][data-font-family="Inter"]')
        if (!found) throw new Error('no picker yet')
        return found as HTMLElement
      },
      { timeout: 60_000, interval: 50 },
    )
    expect(document.body.textContent).toContain('GladOffice fonts')
    option.click()
    flushSync()
    expect(label(editor).fontFamily).toBe('Inter')
    expect(document.querySelector('[role="option"]')).toBeNull()
  }, 90_000)
})

function textSetup() {
  const editor = new Editor()
  const project = makeProject({ bones: [], nodes: [] })
  const text = createText({ id: 'label', text: 'Hello' })
  editor.document.replaceProject(
    {
      ...project,
      nodes: { ...project.nodes, label: text },
      rootIds: [...project.rootIds, 'label'],
    },
    true,
  )
  editor.selection.select(['label'])
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  return { editor, view }
}

function label(editor: Editor): TextNode {
  return editor.document.project.nodes.label as TextNode
}
