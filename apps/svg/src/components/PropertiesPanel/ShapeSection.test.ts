// SPDX-License-Identifier: Apache-2.0
// Properties › Rectangle and Properties › Ellipse (docs/spec/svg-editor.md, Shape handles).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { makeProject, rect } from '../../bones/testing'
import { loadLazyParts } from '../../lazy-parts'
import type { BoneNode } from '../../bones/types'
import { createEllipse } from '../../model/factories'
import type { EllipseNode, RectNode } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'

// the section loads on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
afterEach(() => document.body.replaceChildren())

function setup(node: BoneNode) {
  const editor = new Editor()
  editor.document.replaceProject(makeProject({ bones: [], nodes: [node] }), true)
  enterMode(editor, 'design')
  editor.selection.select([node.id])
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  flushSync()
  const type = (name: string, value: string) => {
    const input = view.getByRole('spinbutton', { name }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = value
    fireEvent.input(input)
    // leaving the field commits the typing
    fireEvent.blur(input)
    flushSync()
  }
  const button = (name: string) => view.getByRole('button', { name }) as HTMLButtonElement
  const current = <T>() => editor.document.project.nodes[node.id] as T
  return { editor, view, type, button, current }
}

describe('Properties › Rectangle and Ellipse', () => {
  it("Properties edits the rectangle's radii and the ellipse's angles and arc type", () => {
    const box = setup(rect('box', { x: 10, y: 10 }))
    box.type('Radius X', '6')
    expect(box.current<RectNode>()).toMatchObject({ rx: 6 })
    expect(box.current<RectNode>().ry).toBeUndefined()
    box.type('Radius Y', '4')
    expect(box.current<RectNode>()).toMatchObject({ rx: 6, ry: 4 })
    // back to equal: ry is left out again
    box.type('Radius Y', '6')
    expect(box.current<RectNode>().ry).toBeUndefined()
    document.body.replaceChildren()

    const oval = setup(createEllipse({ id: 'o', name: 'o', rx: 40, ry: 20 }))
    // a whole ellipse: 0° to 360°, no arc type to pick
    expect((oval.view.getByRole('spinbutton', { name: 'End' }) as HTMLInputElement).value).toBe(
      '360',
    )
    expect(oval.button('Slice').disabled).toBe(true)
    oval.type('End', '270')
    expect(oval.current<EllipseNode>()).toMatchObject({
      startAngle: 0,
      endAngle: 270,
      arcType: 'slice',
    })
    expect(oval.button('Chord').disabled).toBe(false)
    oval.button('Chord').click()
    flushSync()
    expect(oval.current<EllipseNode>().arcType).toBe('chord')
    expect(oval.button('Chord').getAttribute('aria-pressed')).toBe('true')
    // equal angles: whole again
    oval.type('Start', '270')
    expect(oval.current<EllipseNode>().startAngle).toBeUndefined()
    expect(oval.current<EllipseNode>().arcType).toBeUndefined()
    oval.editor.document.undo()
    expect(oval.current<EllipseNode>().arcType).toBe('chord')
  })

  it('a layer whose id is a property name keeps its size when a radius changes', () => {
    const box = setup({ ...rect('width', { x: 10, y: 10 }) })
    box.type('Radius X', '5')
    expect(box.current<RectNode>()).toMatchObject({ width: 40, height: 20, rx: 5 })
  })

  it('typing Radius X digit by digit keeps a differing Radius Y', () => {
    const box = setup({ ...rect('box', { x: 10, y: 10 }), rx: 1, ry: 3 } as RectNode)
    const input = box.view.getByRole('spinbutton', { name: 'Radius X' }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = ''
    for (const key of ['3', '0']) {
      input.value += key
      fireEvent.input(input)
      flushSync()
    }
    fireEvent.blur(input)
    flushSync()
    expect(box.current<RectNode>()).toMatchObject({ rx: 30, ry: 3 })
    // equal radii once typed: ry is left out
    box.type('Radius Y', '30')
    expect(box.current<RectNode>().ry).toBeUndefined()
    // the typing and its tidy-up are one undo step
    box.editor.document.undo()
    expect(box.current<RectNode>()).toMatchObject({ rx: 30, ry: 3 })
  })

  it('an empty or invalid field left sends nothing and shows the value again', () => {
    const box = setup({ ...rect('box', { x: 10, y: 10 }), rx: 1 } as RectNode)
    const input = box.view.getByRole('spinbutton', { name: 'Radius X' }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = '9'
    fireEvent.input(input)
    input.value = ''
    fireEvent.input(input)
    fireEvent.blur(input)
    flushSync()
    expect(box.current<RectNode>().rx).toBe(1)
    expect(box.editor.document.canUndo()).toBe(false)
    expect(input.value).toBe('1')
  })

  it('Enter ends an undo step: the next typing in the field is one of its own', () => {
    const box = setup({ ...rect('box', { x: 10, y: 10 }), rx: 1 } as RectNode)
    const input = box.view.getByRole('spinbutton', { name: 'Radius X' }) as HTMLInputElement
    fireEvent.focus(input)
    for (const value of ['5', '8']) {
      input.value = value
      fireEvent.input(input)
      fireEvent.keyDown(input, { key: 'Enter' })
      flushSync()
    }
    expect(box.current<RectNode>().rx).toBe(8)
    box.editor.document.undo()
    expect(box.current<RectNode>().rx).toBe(5)
  })

  it('typing an angle digit by digit keeps the other angle and the arc type', () => {
    const oval = setup(
      createEllipse({ id: 'o', rx: 40, ry: 20, startAngle: 3, endAngle: 90, arcType: 'chord' }),
    )
    const input = oval.view.getByRole('spinbutton', { name: 'End' }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = ''
    // each key adds to what the field shows, as a keyboard does
    for (const key of ['3', '0']) {
      input.value += key
      fireEvent.input(input)
      flushSync()
    }
    expect(input.value).toBe('30')
    // nothing is sent while typing: the 3 never made the ellipse whole
    expect(oval.current<EllipseNode>()).toMatchObject({ endAngle: 90 })
    fireEvent.blur(input)
    flushSync()
    expect(oval.current<EllipseNode>()).toMatchObject({
      startAngle: 3,
      endAngle: 30,
      arcType: 'chord',
    })
    expect(input.value).toBe('30')
  })
})
