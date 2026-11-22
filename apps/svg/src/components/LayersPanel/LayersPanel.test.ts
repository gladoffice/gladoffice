// SPDX-License-Identifier: Apache-2.0
// Attaching layers to bones from the Layers panel (docs/spec/svg-bones.md, Editing).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { bone, makeProject, rect } from '../../bones/testing'
import { Editor, editorContext } from '../../store/editor.svelte'
import LayersPanel from './LayersPanel.svelte'

afterEach(() => document.body.replaceChildren())

function setup(withBones = true) {
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({
      bones: withBones ? [bone('torso', null, 0, 0, 0, 50), bone('arm', 'torso', 50, 0)] : [],
      nodes: [rect('shirt', {}, 'torso'), rect('cuff', {})],
    }),
    true,
  )
  const view = render(LayersPanel, { context: editorContext(editor) })
  const row = (name: string) =>
    [...view.container.querySelectorAll<HTMLElement>('.layer-row')].find((element) =>
      element.textContent?.includes(name),
    )!
  return { editor, view, row }
}

describe('Layers panel and bones', () => {
  it('marks an attached layer with a bone glyph named after its bone', () => {
    const { view, row } = setup()
    const glyph = view.getByRole('img', { name: 'Attached to torso' })
    expect(glyph.getAttribute('title')).toBe('torso')
    expect(row('shirt').contains(glyph)).toBe(true)
    expect(row('cuff').querySelector('.layer-bone')).toBeNull()
  })

  it('attaches through Attach to bone and detaches through Detach from bone', () => {
    const { editor, view, row } = setup()
    fireEvent.contextMenu(row('cuff'))
    flushSync()
    expect(view.getByRole('menuitem', { name: 'Detach from bone' })).toHaveProperty(
      'disabled',
      true,
    )
    view.getByRole('menuitem', { name: 'Attach to bone' }).click()
    flushSync()
    const submenu = view.getByRole('menu', { name: 'Attach to bone' })
    const items = [...submenu.querySelectorAll('[role="menuitem"]')]
    expect(items.map((item) => item.textContent)).toEqual(['torso', '   arm'])
    ;(items[1] as HTMLElement).click()
    flushSync()
    expect(editor.document.project.nodes.cuff.boneId).toBe('arm')
    expect(view.queryByRole('menu')).toBeNull()

    fireEvent.contextMenu(row('cuff'))
    flushSync()
    view.getByRole('menuitem', { name: 'Detach from bone' }).click()
    flushSync()
    expect(editor.document.project.nodes.cuff.boneId).toBeUndefined()
  })

  it('disables Attach to bone while the document has no bones', () => {
    const { view, row } = setup(false)
    fireEvent.contextMenu(row('cuff'))
    flushSync()
    expect(view.getByRole('menuitem', { name: 'Attach to bone' })).toHaveProperty('disabled', true)
  })

  it('renaming a layer selects its old name', () => {
    const { view, row } = setup(false)
    fireEvent.dblClick(row('cuff'))
    flushSync()
    const input = view.getByRole('textbox', { name: 'Layer name' }) as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'cuff'.length])
  })
})

// docs/spec/accessibility.md, Keyboard: a row a pointer selects has a focusable control
describe('Layers panel from the keyboard', () => {
  it("a layer's name is a button that selects it, says it is selected, and F2 renames it", () => {
    const { editor, view } = setup(false)
    const name = view.getByRole('button', { name: 'cuff' })
    name.focus()
    // a keyboard press on a button arrives as its click
    name.click()
    flushSync()
    expect(editor.selection.selectedIds).toEqual(['cuff'])
    expect(name.getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(name, { key: 'F2' })
    flushSync()
    expect(view.getByRole('textbox', { name: 'Layer name' })).toHaveProperty('value', 'cuff')
  })
})
