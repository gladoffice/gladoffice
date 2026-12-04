// SPDX-License-Identifier: Apache-2.0
// An edit of several selected layers changes the one value edited, each layer keeping its
// own others (docs/spec/svg-editor.md, Properties).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { makeProject } from '../../bones/testing'
import { createRect } from '../../model/factories'
import type { DropShadow, Paint, RectNode, SceneNode } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'

afterEach(() => document.body.replaceChildren())

function setup(nodes: SceneNode[]) {
  const editor = new Editor()
  editor.document.replaceProject(makeProject({ bones: [], nodes }), true)
  enterMode(editor, 'design')
  editor.selection.select(nodes.map((node) => node.id))
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  flushSync()
  const node = (id: string) => editor.document.project.nodes[id] as RectNode
  return { editor, view, node }
}

const shadow = (color: string): DropShadow => ({ x: 2, y: 2, blur: 3, color, opacity: 0.5 })
const gradient = (colors: string[], width: number): Paint => ({
  kind: 'linear-gradient',
  from: { x: 0, y: 0 },
  to: { x: 0, y: width },
  stops: colors.map((color, index) => ({ offset: index, color, opacity: 1 })),
})

describe('editing several layers at once', () => {
  it('one shadow field changes only that field on each layer', () => {
    const { view, node } = setup([
      { ...createRect({ id: 'a' }), shadow: shadow('#000000') },
      { ...createRect({ id: 'b' }), shadow: shadow('#ff0000') },
    ])
    const input = view.getByRole('spinbutton', { name: 'Offset X' }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = '9'
    fireEvent.input(input)
    flushSync()
    expect(node('a').shadow).toMatchObject({ x: 9, color: '#000000' })
    expect(node('b').shadow).toMatchObject({ x: 9, color: '#ff0000' })
  })

  it('adding a shadow leaves a layer that has one alone', () => {
    const { view, node } = setup([
      createRect({ id: 'a' }),
      { ...createRect({ id: 'b' }), shadow: shadow('#ff0000') },
    ])
    view.getByRole('button', { name: 'Add drop shadow' }).click()
    flushSync()
    expect(node('a').shadow).toBeDefined()
    expect(node('b').shadow).toMatchObject({ color: '#ff0000' })
  })

  it("a gradient angle turns each layer's own gradient across its own box", () => {
    const { view, node } = setup([
      createRect({ id: 'a', width: 100, height: 50, fill: gradient(['#000000', '#ffffff'], 50) }),
      createRect({ id: 'b', width: 400, height: 50, fill: gradient(['#ff0000', '#00ff00'], 50) }),
    ])
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const presets = view.getByRole('group', { name: 'Angle presets' })
    ;(presets.querySelector('button') as HTMLButtonElement).click()
    flushSync()
    const [a, b] = [node('a').fill, node('b').fill] as Extract<Paint, { kind: 'linear-gradient' }>[]
    expect(a!.stops.map((stop) => stop.color)).toEqual(['#000000', '#ffffff'])
    expect(b!.stops.map((stop) => stop.color)).toEqual(['#ff0000', '#00ff00'])
    expect(a!.to.x).toBe(100)
    expect(b!.to.x).toBe(400)
  })
})
