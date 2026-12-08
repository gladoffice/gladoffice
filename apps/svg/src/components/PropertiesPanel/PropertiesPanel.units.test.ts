// SPDX-License-Identifier: Apache-2.0
// Every field of Properties shows its unit inside it (docs/spec/shell.md, UI consistency ›
// Units inside number fields).
import { render } from '@testing-library/svelte'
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
  const unitOf = (name: string) =>
    view
      .getByRole('spinbutton', { name })
      .closest('.property-field')
      ?.querySelector('.property-suffix')?.textContent
  return { unitOf }
}

describe('SVG Vector units', () => {
  it('svg: the font size field shows its unit', () => {
    const { unitOf } = setup(createText({ id: 'label', text: 'Hi' }) as BoneNode)
    expect(unitOf('Size')).toBe('px')
  })

  it('every transform and appearance field shows its unit', () => {
    const { unitOf } = setup(rect('card', { x: 10, y: 20 }))
    const expected: Record<string, string> = {
      X: 'px',
      Y: 'px',
      W: 'px',
      H: 'px',
      Rotation: '°',
      Skew: '°',
      'Scale X': '×',
      'Scale Y': '×',
      Opacity: '%',
    }
    for (const [name, unit] of Object.entries(expected)) expect(unitOf(name), name).toBe(unit)
  })
})
