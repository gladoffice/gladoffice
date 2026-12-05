// SPDX-License-Identifier: Apache-2.0
// An edit of several selected layers changes the one value edited, each layer keeping its
// own others (docs/spec/svg-editor.md, Properties).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { makeProject } from '../../bones/testing'
import { createRect, DEFAULT_STROKE } from '../../model/factories'
import type { DropShadow, Paint, RectNode, SceneNode, Stroke } from '../../model/types'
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

  it('different paints offer no gradient edit, and a solid colour replaces them all', () => {
    const dots = {
      ...createRect({ id: 'b' }),
      fill: { kind: 'none' },
      attrs: { fill: 'url(#dots)' },
    }
    const { view, node } = setup([
      createRect({ id: 'a', width: 100, height: 50, fill: gradient(['#000000', '#ffffff'], 50) }),
      dots as RectNode,
    ])
    const trigger = view.getByRole('button', { name: 'Edit Fill' })
    expect(trigger.textContent).toContain('Mixed')
    trigger.click()
    flushSync()
    expect(view.queryByRole('group', { name: 'Angle presets' })).toBeNull()
    // looking leaves the patterned layer alone
    expect(node('b').attrs).toEqual({ fill: 'url(#dots)' })
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    expect(node('a').fill.kind).toBe('solid')
    expect(node('b').fill).toEqual(node('a').fill)
  })

  it('one gradient shared by the layers is edited on all of them', () => {
    const shared = gradient(['#000000', '#ffffff'], 50)
    const { view, node } = setup([
      createRect({ id: 'a', width: 100, height: 50, fill: shared }),
      createRect({ id: 'b', width: 100, height: 50, fill: shared }),
    ])
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const presets = view.getByRole('group', { name: 'Angle presets' })
    ;(presets.querySelector('button') as HTMLButtonElement).click()
    flushSync()
    const a = node('a').fill as Extract<Paint, { kind: 'linear-gradient' }>
    expect(a.to.x).toBe(100)
    expect(node('b').fill).toEqual(a)
  })

  it('a stroke edit never gives an unstroked layer a stroke', () => {
    const stroke = {
      ...DEFAULT_STROKE,
      width: 4,
      paint: { kind: 'solid', color: '#ff0000' },
    } as Stroke
    const { view, node } = setup([
      { ...createRect({ id: 'a' }), stroke },
      { ...createRect({ id: 'b' }), stroke: null },
    ])
    const width = view.getByRole('spinbutton', { name: 'Width' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '7'
    fireEvent.input(width)
    flushSync()
    expect(node('a').stroke).toMatchObject({ width: 7 })
    expect(node('b').stroke).toBeNull()
  })

  it('adding a stroke leaves a layer that has one alone', () => {
    const stroke = {
      ...DEFAULT_STROKE,
      width: 4,
      paint: { kind: 'solid', color: '#ff0000' },
    } as Stroke
    const { view, node } = setup([
      { ...createRect({ id: 'a' }), stroke: null },
      { ...createRect({ id: 'b' }), stroke },
    ])
    view.getByRole('button', { name: 'Add stroke' }).click()
    flushSync()
    expect(node('a').stroke).toEqual(DEFAULT_STROKE)
    expect(node('b').stroke).toEqual(stroke)
  })
})
