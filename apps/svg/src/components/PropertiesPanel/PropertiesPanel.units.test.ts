// SPDX-License-Identifier: Apache-2.0
// Every number field shows its unit inside it, and a typed value with a unit converts to the
// field's (docs/spec/shell.md, UI consistency › Units inside number fields).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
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
  const field = (name: string) => view.getByRole('textbox', { name }) as HTMLInputElement
  const unitOf = (input: HTMLInputElement) =>
    document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent
  return { editor, view, field, unitOf, node: () => editor.document.project.nodes[node.id]! }
}

describe('SVG Vector units', () => {
  it('svg: the font size field shows its unit', () => {
    const { field, unitOf } = setup(createText({ id: 'label', text: 'Hi' }) as BoneNode)
    expect(unitOf(field('Size'))).toBe('px')
  })

  it('every transform and appearance field shows its unit', () => {
    const { field, unitOf } = setup(rect('card', { x: 10, y: 20 }))
    const expected: Record<string, string> = {
      X: 'px',
      Y: 'px',
      W: 'px',
      H: 'px',
      Rotation: '°',
      Skew: '°',
      'Scale X': '×',
      'Scale Y': '×',
      'Anchor X': 'px',
      'Anchor Y': 'px',
      Opacity: '%',
    }
    for (const [name, unit] of Object.entries(expected))
      expect(unitOf(field(name)), name).toBe(unit)
  })

  it('a typed unit converts in a NumericProperty when the field is sent', () => {
    const { field, node } = setup(rect('card', { x: 10, y: 20 }))
    const x = field('X')
    fireEvent.focus(x)
    x.value = '1in'
    fireEvent.input(x)
    flushSync()
    // typing changes nothing until Enter or leaving the field
    expect(node().transform.x).toBe(10)
    fireEvent.keyDown(x, { key: 'Enter' })
    flushSync()
    expect(node().transform.x).toBe(96)
    const rotation = field('Rotation')
    fireEvent.focus(rotation)
    rotation.value = '45deg'
    fireEvent.input(rotation)
    fireEvent.blur(rotation)
    flushSync()
    expect(node().transform.rotation).toBe(45)
  })

  it('ArrowUp steps what is shown and a text that is no number goes back on leaving', () => {
    const { field, node } = setup(rect('card', { x: 10, y: 20 }))
    const x = field('X')
    fireEvent.focus(x)
    fireEvent.keyDown(x, { key: 'ArrowUp' })
    flushSync()
    expect(x.value).toBe('11')
    fireEvent.keyDown(x, { key: 'Enter' })
    flushSync()
    expect(node().transform.x).toBe(11)
    x.value = '12p'
    fireEvent.input(x)
    fireEvent.blur(x)
    flushSync()
    expect(x.value).toBe('11')
    expect(node().transform.x).toBe(11)
  })
})
