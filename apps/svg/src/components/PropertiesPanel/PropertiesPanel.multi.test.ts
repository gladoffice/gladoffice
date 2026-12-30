// SPDX-License-Identifier: Apache-2.0
// An edit of several selected layers changes the one value edited, each layer keeping its
// own others (docs/spec/svg-editor.md, Properties).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { loadLazyParts } from '../../lazy-parts'
import { makeProject } from '../../bones/testing'
import { createRect, DEFAULT_STROKE } from '../../model/factories'
import type { DropShadow, Paint, RectNode, SceneNode, Stroke } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'

beforeAll(loadLazyParts)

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
  it('typed text is dropped once another layer is selected without leaving the field', () => {
    const { editor, view, node } = setup([
      createRect({ id: 'a', width: 10 }),
      createRect({ id: 'b', width: 20 }),
    ])
    editor.selection.select(['a'])
    flushSync()
    const width = view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '77'
    fireEvent.input(width)
    // select-next by a shortcut or the AI: the field keeps its focus
    editor.selection.select(['b'])
    flushSync()
    fireEvent.blur(width)
    flushSync()
    expect([node('a').width, node('b').width]).toEqual([10, 20])
    expect(editor.document.canUndo()).toBe(false)
  })

  it('a stepped value applies to its layer before a press selects another', () => {
    const { editor, view, node } = setup([
      createRect({ id: 'a', width: 10 }),
      createRect({ id: 'b', width: 20 }),
    ])
    editor.selection.select(['a'])
    flushSync()
    const canvas = document.body.appendChild(document.createElement('div'))
    // the canvas selects as the press starts, before the browser's blur
    canvas.addEventListener('pointerdown', () => editor.selection.select(['b']))
    const width = view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    width.focus()
    for (let i = 0; i < 5; i++) fireEvent.keyDown(width, { key: 'ArrowUp' })
    fireEvent.pointerDown(canvas)
    flushSync()
    expect([node('a').width, node('b').width]).toEqual([15, 20])
    editor.document.undo()
    expect(node('a').width).toBe(10)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('Escape drops a typed or stepped value and keeps the selection', () => {
    const { editor, view, node } = setup([createRect({ id: 'a', width: 10 })])
    const width = view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    width.focus()
    fireEvent.input(width, { target: { value: '77' } })
    flushSync()
    fireEvent.keyDown(width, { key: 'Escape' })
    flushSync()
    expect(width.value).toBe('10')
    fireEvent.keyDown(width, { key: 'ArrowUp' })
    flushSync()
    expect(width.value).toBe('11')
    fireEvent.keyDown(width, { key: 'Escape' })
    width.blur()
    flushSync()
    expect(width.value).toBe('10')
    expect(node('a').width).toBe(10)
    expect(editor.selection.selectedIds).toEqual(['a'])
    expect(editor.document.canUndo()).toBe(false)
  })

  it('the Enter and Escape of an input method leave the typed value waiting', () => {
    const { editor, view, node } = setup([createRect({ id: 'a', width: 10 })])
    const width = view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    width.focus()
    fireEvent.input(width, { target: { value: '77' } })
    flushSync()
    for (const key of ['Escape', 'Enter']) fireEvent.keyDown(width, { key, keyCode: 229 })
    flushSync()
    expect(width.value).toBe('77')
    expect(node('a').width).toBe(10)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('typed text is dropped once the document has changed some other way', () => {
    const { editor, view, node } = setup([
      createRect({ id: 'a', width: 10 }),
      createRect({ id: 'b', width: 20 }),
    ])
    editor.selection.select(['a'])
    flushSync()
    const selected = editor.selection.selectedIds
    const width = view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '77'
    fireEvent.input(width)
    // an AI edit to another layer while the field is focused; the selection stays
    editor.document.replaceProject(
      makeProject({
        bones: [],
        nodes: [createRect({ id: 'a', width: 10 }), createRect({ id: 'b', width: 30 })],
      }),
      false,
    )
    flushSync()
    expect(editor.selection.selectedIds).toBe(selected)
    expect(width.value).toBe('10')
    fireEvent.keyDown(width, { key: 'Enter' })
    flushSync()
    expect([node('a').width, node('b').width]).toEqual([10, 30])
    // the next typing is for the document as it is now
    width.value = '44'
    fireEvent.input(width)
    fireEvent.blur(width)
    flushSync()
    expect(node('a').width).toBe(44)
  })

  it('a field left as a redo removes it sends nothing', () => {
    const { editor, view } = setup([createRect({ id: 'a' })])
    editor.selection.clear()
    flushSync()
    const artboard = () => editor.document.project
    const height = view.getByRole('spinbutton', { name: 'Height' }) as HTMLInputElement
    fireEvent.focus(height)
    height.value = '500'
    fireEvent.input(height)
    fireEvent.blur(height)
    flushSync()
    editor.document.undo()
    flushSync()
    const width = view.getByRole('spinbutton', { name: 'Width' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '77'
    fireEvent.input(width)
    // Chromium blurs a focused field as its panel is removed, before any reset of it runs
    const { remove } = Element.prototype
    Element.prototype.remove = function (this: Element) {
      if (this.contains(width)) fireEvent.blur(width)
      remove.call(this)
    }
    // the redo and a layer selected with it: the artboard fields go
    try {
      editor.document.redo()
      editor.selection.select(['a'])
      flushSync()
    } finally {
      Element.prototype.remove = remove
    }
    expect(view.queryByRole('spinbutton', { name: 'Width' })).toBeNull()
    expect(artboard()).toMatchObject({ width: 800, height: 500 })
  })

  it('a field left as a new selection removes it sends nothing', () => {
    const { editor, view } = setup([createRect({ id: 'a' })])
    editor.selection.clear()
    flushSync()
    const width = view.getByRole('spinbutton', { name: 'Width' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '77'
    fireEvent.input(width)
    // a layer row's click() selects without moving the focus; Chromium blurs the field as
    // its panel goes, before any reset of it runs
    const { remove } = Element.prototype
    Element.prototype.remove = function (this: Element) {
      if (this.contains(width)) fireEvent.blur(width)
      remove.call(this)
    }
    try {
      editor.selection.select(['a'])
      flushSync()
    } finally {
      Element.prototype.remove = remove
    }
    expect(view.queryByRole('spinbutton', { name: 'Width' })).toBeNull()
    expect(editor.document.project.width).toBe(800)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('typed text is dropped by an undo and redo, though they bring the document back', () => {
    const { editor, view, node } = setup([createRect({ id: 'a', width: 10, height: 10 })])
    const height = view.getByRole('spinbutton', { name: 'H' }) as HTMLInputElement
    fireEvent.focus(height)
    height.value = '15'
    fireEvent.input(height)
    fireEvent.blur(height)
    flushSync()
    const width = view.getByRole('spinbutton', { name: 'W' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '77'
    fireEvent.input(width)
    editor.document.undo()
    editor.document.redo()
    flushSync()
    fireEvent.keyDown(width, { key: 'Enter' })
    flushSync()
    expect(node('a')).toMatchObject({ width: 10, height: 15 })
  })

  it('one shadow field changes only that field on each layer', () => {
    const { view, node } = setup([
      { ...createRect({ id: 'a' }), shadow: shadow('#000000') },
      { ...createRect({ id: 'b' }), shadow: shadow('#ff0000') },
    ])
    const input = view.getByRole('spinbutton', { name: 'Offset X' }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = '9'
    fireEvent.input(input)
    fireEvent.blur(input)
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

  it('a kept pattern stroke is read-only: only None or Solid, which replace it whole', () => {
    const red = {
      ...DEFAULT_STROKE,
      width: 5,
      paint: { kind: 'solid', color: '#ff0000' },
    } as Stroke
    // as the importer keeps stroke="url(#dots)": the paint in attrs, no modelled stroke
    const dotted = { ...createRect({ id: 'p' }), stroke: null, attrs: { stroke: 'url(#dots)' } }

    const alone = setup([dotted as RectNode])
    expect(alone.view.getByRole('button', { name: 'Remove stroke' })).toBeTruthy()
    expect(alone.view.getByRole('button', { name: 'Edit Stroke' }).textContent).toContain('Mixed')
    // its width, cap and join are not the model's: no control for them
    expect(alone.view.queryByRole('spinbutton', { name: 'Width' })).toBeNull()
    document.body.replaceChildren()

    const added = setup([{ ...createRect({ id: 'a' }), stroke: null }, dotted as RectNode])
    added.view.getByRole('button', { name: 'Add stroke' }).click()
    flushSync()
    expect(added.node('p').attrs).toEqual({ stroke: 'url(#dots)' })
    expect(added.node('p').stroke).toBeNull()
    document.body.replaceChildren()

    // the patterned layer first, as Codex found it
    const { view, node } = setup([dotted as RectNode, { ...createRect({ id: 'a' }), stroke: red }])
    expect(view.queryByRole('spinbutton', { name: 'Width' })).toBeNull()
    view.getByRole('button', { name: 'Edit Stroke' }).click()
    flushSync()
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    // the kept stroke is replaced whole; the modelled one keeps its width
    expect(node('p').stroke).toMatchObject({
      width: DEFAULT_STROKE.width,
      paint: { kind: 'solid' },
    })
    expect(node('p').attrs?.stroke).toBeUndefined()
    expect(node('a').stroke).toMatchObject({ width: 5, paint: node('p').stroke!.paint })
    // then it is an ordinary stroke
    expect(view.getByRole('spinbutton', { name: 'Width' })).toBeTruthy()
  })

  it('Solid or None on a kept stroke drops the stroke parts kept with it', () => {
    const attrs = { stroke: 'url(#dots)', 'stroke-opacity': '0', 'stroke-width': '4', id: 'x' }
    const dotted = (id: string) => ({ ...createRect({ id }), stroke: null, attrs }) as RectNode
    const { view, node } = setup([dotted('p')])
    view.getByRole('button', { name: 'Edit Stroke' }).click()
    flushSync()
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    // a solid stroke at opacity 0 would be invisible
    expect(node('p').attrs).toEqual({ id: 'x' })
    expect(node('p').stroke?.paint.kind).toBe('solid')
    document.body.replaceChildren()

    const removed = setup([dotted('q')])
    removed.view.getByRole('button', { name: 'Remove stroke' }).click()
    flushSync()
    expect(removed.node('q').attrs).toEqual({ id: 'x' })
    expect(removed.node('q').stroke).toBeNull()
    document.body.replaceChildren()

    // the picker's None does the same
    const none = setup([dotted('r')])
    none.view.getByRole('button', { name: 'Edit Stroke' }).click()
    flushSync()
    none.view.getByRole('button', { name: 'None' }).click()
    flushSync()
    expect(none.node('r').attrs).toEqual({ id: 'x' })
    expect(none.node('r').stroke).toBeNull()
  })

  it("a kept stroke paint's width is edited in Properties and keeps the paint", () => {
    // as the importer keeps stroke="url(#dots)": a modelled stroke with paint none
    const kept = { ...DEFAULT_STROKE, width: 4, paint: { kind: 'none' } } as Stroke
    const dotted = { ...createRect({ id: 'p' }), stroke: kept, attrs: { stroke: 'url(#dots)' } }
    const { view, node } = setup([dotted as RectNode])
    expect(view.getByRole('button', { name: 'Edit Stroke' }).textContent).toContain('Mixed')
    const width = view.getByRole('spinbutton', { name: 'Width' }) as HTMLInputElement
    fireEvent.focus(width)
    width.value = '7'
    fireEvent.input(width)
    fireEvent.blur(width)
    flushSync()
    expect(node('p').stroke).toMatchObject({ width: 7, paint: { kind: 'none' } })
    expect(node('p').attrs?.stroke).toBe('url(#dots)')
    // Solid replaces the paint; the stroke keeps its width
    view.getByRole('button', { name: 'Edit Stroke' }).click()
    flushSync()
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    expect(node('p').stroke).toMatchObject({ width: 7, paint: { kind: 'solid' } })
    expect(node('p').attrs?.stroke).toBeUndefined()
  })

  it("Solid from a shared gradient starts from its first stop's colour and alpha", async () => {
    const faint: Paint = {
      kind: 'linear-gradient',
      from: { x: 0, y: 0 },
      to: { x: 0, y: 50 },
      stops: [
        { offset: 0, color: '#ff0000', opacity: 0.25 },
        { offset: 1, color: '#0000ff', opacity: 1 },
      ],
    }
    const { view, node } = setup([
      createRect({ id: 'a', width: 100, height: 50, fill: faint }),
      createRect({ id: 'b', width: 400, height: 50, fill: faint }),
    ])
    const trigger = view.getByRole('button', { name: 'Edit Fill' })
    expect(trigger.textContent).toContain('25%')
    trigger.click()
    flushSync()
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    expect(node('a').fill).toEqual({ kind: 'solid', color: 'rgba(255,0,0,0.25)' })
    expect(node('b').fill).toEqual(node('a').fill)
  })

  it('a solid paint shared by several layers keeps its colour controls', async () => {
    const red: Paint = { kind: 'solid', color: '#ff0000' }
    const { view } = setup([createRect({ id: 'a', fill: red }), createRect({ id: 'b', fill: red })])
    view.getByRole('button', { name: 'Edit Fill' }).click()
    await openedControls()
    expect(popoverInputs(view).length).toBeGreaterThan(0)
  })

  it("Enter ends a gradient angle's undo step, as in every number field", () => {
    const { view, editor, node } = setup([
      createRect({ id: 'a', width: 100, height: 50, fill: gradient(['#000000', '#ffffff'], 50) }),
    ])
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const angle = view.getByRole('spinbutton', { name: 'Angle' }) as HTMLInputElement
    const at = () => {
      const fill = node('a').fill as Extract<Paint, { kind: 'linear-gradient' }>
      return Math.round(
        (Math.atan2(fill.to.y - fill.from.y, fill.to.x - fill.from.x) * 180) / Math.PI,
      )
    }
    fireEvent.focus(angle)
    for (const value of ['45', '90']) {
      angle.value = value
      fireEvent.input(angle)
      fireEvent.keyDown(angle, { key: 'Enter' })
      flushSync()
    }
    expect(at()).toBe(90)
    editor.document.undo()
    expect(at()).toBe(45)
  })

  it("a stop's rgba() alpha is the picker's alpha, and a new colour keeps it", async () => {
    const fill = gradient(['rgba(255,0,0,0.25)', '#ffffff'], 50)
    const { view, node } = setup([createRect({ id: 'a', fill })])
    const trigger = view.getByRole('button', { name: 'Edit Fill' })
    expect(trigger.textContent).toContain('25%')
    trigger.click()
    flushSync()
    const hex = (await view.findByRole(
      'textbox',
      { name: /Hex/ },
      { timeout: 15_000 },
    )) as HTMLInputElement
    fireEvent.focus(hex)
    hex.value = '#00ff00'
    fireEvent.input(hex)
    flushSync()
    const stop = () => (node('a').fill as Extract<Paint, { kind: 'linear-gradient' }>).stops[0]
    expect(stop()).toMatchObject({ color: '#00ff00', opacity: 0.25 })
    // a palette swatch keeps it too
    const swatch = view
      .getByLabelText('Color swatches')
      .querySelector<HTMLButtonElement>('button:not([aria-label*="#00ff00" i])')!
    swatch.click()
    flushSync()
    expect(stop()!.color).not.toBe('#00ff00')
    expect(stop()!.opacity).toBe(0.25)
  })

  it('a gradient without stops reads and turns Solid without failing', () => {
    const empty: Paint = {
      kind: 'linear-gradient',
      from: { x: 0, y: 0 },
      to: { x: 10, y: 0 },
      stops: [],
    }
    const single = setup([createRect({ id: 'a', fill: empty })])
    single.view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    document.body.replaceChildren()
    const { view, node } = setup([
      createRect({ id: 'a', fill: empty }),
      createRect({ id: 'b', fill: empty }),
    ])
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    view.getByRole('button', { name: 'Solid' }).click()
    flushSync()
    expect(node('a').fill.kind).toBe('solid')
    expect(node('b').fill).toEqual(node('a').fill)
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
    fireEvent.blur(width)
    flushSync()
    expect(node('a').stroke).toMatchObject({ width: 7 })
    expect(node('b').stroke).toBeNull()
  })

  it('tabbing out of Dash edits nothing', () => {
    const solid = { ...DEFAULT_STROKE, width: 4, paint: { kind: 'solid', color: '#ff0000' } }
    const { editor, view, node } = setup([
      { ...createRect({ id: 'a' }), stroke: { ...solid, dash: [8, 4] } as Stroke },
      { ...createRect({ id: 'b' }), stroke: { ...solid, dash: [2, 2] } as Stroke },
    ])
    const dash = view.getByLabelText('Dash') as HTMLInputElement
    fireEvent.focus(dash)
    fireEvent.blur(dash)
    flushSync()
    expect([node('a').stroke?.dash, node('b').stroke?.dash]).toEqual([
      [8, 4],
      [2, 2],
    ])
    expect(editor.document.canUndo()).toBe(false)
    fireEvent.focus(dash)
    dash.value = '8 4'
    fireEvent.input(dash)
    fireEvent.blur(dash)
    flushSync()
    expect([node('a').stroke?.dash, node('b').stroke?.dash]).toEqual([
      [8, 4],
      [8, 4],
    ])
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
