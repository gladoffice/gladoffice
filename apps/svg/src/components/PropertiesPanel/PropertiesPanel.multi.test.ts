// SPDX-License-Identifier: Apache-2.0
// An edit of several selected layers changes the one value edited, each layer keeping its
// own others (docs/spec/svg-editor.md, Properties).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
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

/** Waits for the picker's lazily loaded colour controls, so a wrongly shown one is there. */
async function openedControls() {
  flushSync()
  await import('../ColorPicker/ColorControls.svelte')
  await tick()
  await tick()
}

function popoverInputs(view: { container: HTMLElement }) {
  return [...view.container.querySelectorAll('.color-popover input')]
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

  it('a gradient shared by several layers is shown, not edited', async () => {
    const shared = gradient(['#000000', '#ffffff'], 50)
    const { view, node } = setup([
      createRect({ id: 'a', width: 100, height: 50, fill: shared }),
      createRect({ id: 'b', width: 400, height: 50, fill: shared }),
    ])
    const trigger = view.getByRole('button', { name: 'Edit Fill' })
    expect(trigger.textContent).not.toContain('Mixed')
    trigger.click()
    await openedControls()
    // its geometry is one layer's box: no angle, type, stop or colour to edit
    expect(view.queryByRole('group', { name: 'Angle presets' })).toBeNull()
    expect(view.queryByRole('button', { name: 'Gradient' })).toBeNull()
    expect(popoverInputs(view)).toEqual([])
    expect(node('b').fill).toEqual(shared)
  })

  it('two gradients differing only in stops are Mixed, with nothing but None and Solid', async () => {
    const { view, node } = setup([
      createRect({ id: 'a', fill: gradient(['#000000', '#ffffff'], 50) }),
      createRect({ id: 'b', fill: gradient(['#ff0000', '#ffffff'], 50) }),
    ])
    const trigger = view.getByRole('button', { name: 'Edit Fill' })
    expect(trigger.textContent).toContain('Mixed')
    trigger.click()
    await openedControls()
    // no alpha, colour or stop control to move
    expect(popoverInputs(view)).toEqual([])
    expect(node('a').fill).toEqual(gradient(['#000000', '#ffffff'], 50))
    expect(node('b').fill).toEqual(gradient(['#ff0000', '#ffffff'], 50))
  })

  it('a stroke paint replaces a kept pattern stroke; Add stroke leaves it', () => {
    const red = { ...DEFAULT_STROKE, paint: { kind: 'solid', color: '#ff0000' } } as Stroke
    const dotted = { ...createRect({ id: 'b' }), stroke: null, attrs: { stroke: 'url(#dots)' } }
    const kept = setup([{ ...createRect({ id: 'a' }), stroke: null }, dotted as RectNode])
    kept.view.getByRole('button', { name: 'Add stroke' }).click()
    flushSync()
    expect(kept.node('b').attrs).toEqual({ stroke: 'url(#dots)' })
    expect(kept.node('b').stroke).toBeNull()
    document.body.replaceChildren()

    const { view, node } = setup([{ ...createRect({ id: 'a' }), stroke: red }, dotted as RectNode])
    view.getByRole('button', { name: 'Edit Stroke' }).click()
    flushSync()
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    expect(node('b').stroke?.paint).toEqual(node('a').stroke?.paint)
    expect(node('b').attrs?.stroke).toBeUndefined()
  })

  it("a stop's rgba() alpha is the picker's alpha", () => {
    const fill = gradient(['rgba(255,0,0,0.25)', '#ffffff'], 50)
    const { view } = setup([createRect({ id: 'a', fill })])
    expect(view.getByRole('button', { name: 'Edit Fill' }).textContent).toContain('25%')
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
