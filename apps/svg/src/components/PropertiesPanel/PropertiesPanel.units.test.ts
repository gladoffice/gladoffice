// SPDX-License-Identifier: Apache-2.0
// Every field of Properties shows its unit inside it (docs/spec/shell.md, UI consistency ›
// Units inside number fields).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import type { BoneNode } from '../../bones/types'
import { createText } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'

afterEach(() => {
  document.body.replaceChildren()
})

function setup(node: BoneNode) {
  const editor = new Editor()
  editor.document.replaceProject(makeProject({ bones: [], nodes: [node] }), true)
  enterMode(editor, 'design')
  editor.selection.select([node.id])
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  flushSync()
  const unitOf = (name: string) =>
    view
      .getByRole('spinbutton', { name })
      .closest('.property-field')
      ?.querySelector('.property-suffix')?.textContent
  const field = (name: string) => view.getByRole('spinbutton', { name }) as HTMLInputElement
  return { editor, unitOf, field }
}

describe('SVG Vector units', () => {
  it('svg: the font size field shows its unit', () => {
    const { unitOf } = setup(createText({ id: 'label', text: 'Hi' }) as BoneNode)
    expect(unitOf('Size')).toBe('px')
  })

  it('every transform and appearance field shows its unit; X, Y, W and H of the px canvas none', () => {
    const { unitOf } = setup(rect('card', { x: 10, y: 20 }))
    const expected: Record<string, string | undefined> = {
      X: undefined,
      Y: undefined,
      W: undefined,
      H: undefined,
      Rotation: '°',
      Skew: '°',
      'Scale X': '×',
      'Scale Y': '×',
      Opacity: '%',
    }
    for (const [name, unit] of Object.entries(expected)) expect(unitOf(name), name).toBe(unit)
  })

  it('X, Y, W and H still convert a typed length to px', async () => {
    const { editor, field } = setup(rect('card', { x: 10, y: 20 }))
    const x = field('X')
    fireEvent.focus(x)
    await vi.dynamicImportSettled()
    x.value = '1in'
    fireEvent.input(x)
    fireEvent.blur(x)
    expect(editor.document.project.nodes.card!.transform.x).toBe(96)
  })

  it('a value typed with a unit converts to the field unit', async () => {
    const { editor, field } = setup(createText({ id: 'label', text: 'Hi' }) as BoneNode)
    const size = field('Size')
    // the parser loads with the focus; the commit itself never waits
    fireEvent.focus(size)
    await vi.dynamicImportSettled()
    size.value = '12pt'
    fireEvent.input(size)
    fireEvent.blur(size)
    expect(editor.document.project.nodes.label).toMatchObject({ fontSize: 16 })
    // the arrows step the value as a number field's did; Enter sends it
    fireEvent.keyDown(size, { key: 'ArrowUp' })
    fireEvent.keyDown(size, { key: 'ArrowUp' })
    fireEvent.keyDown(size, { key: 'Enter' })
    expect(editor.document.project.nodes.label).toMatchObject({ fontSize: 18 })
  })

  it('the arrows step a value typed with a unit from its converted value', async () => {
    const { editor, field } = setup(createText({ id: 'label', text: 'Hi' }) as BoneNode)
    const size = field('Size')
    fireEvent.focus(size)
    await vi.dynamicImportSettled()
    // 12 pt = 16 px, one step up
    size.value = '12pt'
    fireEvent.input(size)
    fireEvent.keyDown(size, { key: 'ArrowUp' })
    fireEvent.keyDown(size, { key: 'Enter' })
    expect(editor.document.project.nodes.label).toMatchObject({ fontSize: 17 })
  })
})
