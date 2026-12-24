// SPDX-License-Identifier: Apache-2.0
// Properties › Effects: blur and drop shadow (docs/spec/svg-effects.md, Filters).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { loadLazyParts } from '../../lazy-parts'
import { group, makeProject, rect } from '../../bones/testing'
import type { BoneNode } from '../../bones/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { editorCss, last } from '../../styles/testing'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'
import { pickOption } from './select-testing'

beforeAll(loadLazyParts)

afterEach(() => {
  document.body.replaceChildren()
})

function setup(node: BoneNode = rect('card', { x: 10, y: 20 })) {
  const editor = new Editor()
  editor.document.replaceProject(makeProject({ bones: [], nodes: [node] }), true)
  enterMode(editor, 'design')
  editor.selection.select([node.id])
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  flushSync()
  const number = (name: string) => view.getByRole('spinbutton', { name }) as HTMLInputElement
  const type = (input: HTMLInputElement, value: string) => {
    fireEvent.focus(input)
    input.value = value
    fireEvent.input(input)
    // a number field sends its value once it is left
    fireEvent.blur(input)
    flushSync()
  }
  const click = (name: string) => {
    fireEvent.click(view.getByRole('button', { name }))
    flushSync()
  }
  const undo = () => {
    editor.document.undo()
    flushSync()
  }
  return {
    editor,
    view,
    number,
    type,
    click,
    undo,
    node: () => editor.document.project.nodes[node.id]!,
  }
}

describe('Effects section', () => {
  it('the Effects section sets blur and toggles the drop shadow as undo steps', () => {
    const { number, type, click, undo, node, view } = setup()
    type(number('Blur'), '6')
    expect(node().blur).toBe(6)
    click('Add drop shadow')
    expect(node().shadow).toEqual({ x: 0, y: 4, blur: 4, color: '#000000', opacity: 0.35 })
    type(number('Offset X'), '3')
    type(number('Shadow opacity'), '50')
    expect(node().shadow).toMatchObject({ x: 3, opacity: 0.5 })
    click('Remove drop shadow')
    expect(node().shadow).toBeUndefined()
    expect(view.queryByRole('spinbutton', { name: 'Offset X' })).toBeNull()
    undo()
    expect(node().shadow).toMatchObject({ x: 3, opacity: 0.5 })
    undo()
    undo()
    undo()
    expect(node().shadow).toBeUndefined()
    expect(node().blur).toBe(6)
    undo()
    expect(node().blur ?? 0).toBe(0)
  })

  it('a layer with a kept filter says so', () => {
    const kept = { ...rect('card', {}), attrs: { filter: 'url(#f)' } } as BoneNode
    const { view } = setup(kept)
    expect(view.getByText(/Kept filter from the file/)).toBeTruthy()
  })

  it("the Blend mode dropdown sets the selected layers' blend mode as one undo step", async () => {
    const { view, node, undo } = setup()
    const select = () => view.getByRole('combobox', { name: 'Blend mode' }) as HTMLButtonElement
    expect(select().value).toBe('normal')
    await pickOption(select, 'overlay')
    expect(node().blend).toBe('overlay')
    undo()
    expect(node().blend).toBeUndefined()
  })

  it('the Opacity mask dropdown sets a masked group’s mode as one undo step', async () => {
    const editor = new Editor()
    const masked = { ...group('m', ['a', 'b'], {}), mask: 'luminance' as const }
    editor.document.replaceProject(
      makeProject({ bones: [], nodes: [masked, rect('a', {}), rect('b', {})] }),
      true,
    )
    enterMode(editor, 'design')
    editor.selection.select(['m'])
    const view = render(PropertiesPanel, { context: editorContext(editor) })
    flushSync()
    const select = () => view.getByRole('combobox', { name: 'Opacity mask' }) as HTMLButtonElement
    expect(select().value).toBe('luminance')
    await pickOption(select, 'alpha')
    expect(editor.document.project.nodes.m).toMatchObject({ mask: 'alpha' })
    editor.document.undo()
    expect(editor.document.project.nodes.m).toMatchObject({ mask: 'luminance' })
    editor.selection.select(['a'])
    flushSync()
    expect(view.queryByRole('combobox', { name: 'Opacity mask' })).toBeNull()
  })

  it('a label wider than the label column widens it, so the Blend mode label keeps its gap to the select', () => {
    // jsdom lays nothing out, so the rule is read from the stylesheet: the label column of a
    // label + select row is at least 58px and grows to fit a longer label ("Blend mode",
    // "Start marker"), which never wraps, instead of running into the select.
    expect(last(editorCss(), '.gladoffice-svg .wide-property-field', 'grid-template-columns')).toBe(
      'minmax(58px, max-content) minmax(0, 1fr)',
    )
  })
})
