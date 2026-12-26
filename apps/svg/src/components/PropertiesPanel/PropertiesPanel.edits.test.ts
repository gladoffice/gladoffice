// SPDX-License-Identifier: Apache-2.0
// Every Properties field writes the layer it shows, as one undo step (docs/spec/svg-editor.md,
// Properties; docs/testing/coverage/svg.json).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { importLottie } from '../../io/lottie-import'
import { importSvg } from '../../io/svg-import'
import { serializeSvgFile } from '../../io/svg-file'
import EasingEditor from '../EasingEditor/EasingEditor.svelte'
import TransportBar from '../Timeline/TransportBar.svelte'
import { makeProject, rect } from '../../bones/testing'
import { loadLazyParts } from '../../lazy-parts'
import type { BoneNode } from '../../bones/types'
import { createEllipse, createForeign, createPath, createText } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'
import { pickOption } from './select-testing'

// the Rectangle and Ellipse section loads on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
afterEach(() => {
  vi.restoreAllMocks()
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
  const type = (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    fireEvent.focus(input)
    input.value = value
    fireEvent.input(input)
    // a number field sends its value once it is left
    fireEvent.blur(input)
    flushSync()
  }
  const node_ = () => editor.document.project.nodes[node.id]!
  const undo = () => {
    editor.document.undo()
    flushSync()
  }
  return { editor, view, number, type, node: node_, undo }
}

it('untouched inspector and timing fields preserve imported SVG and animation timing', async () => {
  const { project } =
    importSvg(`<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 310.5 128">
      <defs><linearGradient id="ink"><stop offset="12.345%" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs>
      <g transform="translate(5.3 7)" stroke="navy" stroke-width="1.375">
        <g transform="rotate(13.45) scale(1.25)">
          <rect id="a" x="10%" width="50%" height="30" fill="url(#ink)" opacity=".6137" stroke-dasharray="3.25 1"/>
          <rect id="b" width="80" height="42" stroke-dasharray="2 2"/>
          <text id="t" x="2em" y="35" font-size="1.25em">June</text>
        </g>
      </g></svg>`)
  const {
    project: { duration, fps },
  } = importLottie({ v: '5.7.4', w: 320, h: 240, ip: 0, op: 100, fr: 29.97, layers: [] })
  project.duration = duration
  project.fps = fps
  const easing = { kind: 'bezier' as const, p1: { x: 0.12345, y: 0.4 }, p2: { x: 0.8, y: 1 } }
  const keyframes = [{ id: 'k', time: 0, value: 0.6137, easing }]
  project.tracks = [{ id: 'fade', nodeId: 'a', property: 'opacity', keyframes }]
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, 'animate')
  const context = editorContext(editor)
  const saved = () => serializeSvgFile(editor.document.project)
  const before = saved()
  const view = render(PropertiesPanel, { context })
  const visit = async (...fields: HTMLElement[]) => {
    expect(fields.length).toBeGreaterThan(0)
    for (const field of fields) {
      field.focus()
      await fireEvent.keyDown(field, { key: 'Enter' })
      field.blur()
    }
    expect(saved()).toBe(before)
    expect(editor.document.canUndo()).toBe(false)
  }
  for (const ids of [[], ['t'], ['a', 'b'], ['a']]) {
    editor.selection.select(ids)
    flushSync()
    await visit(...view.container.querySelectorAll<HTMLElement>('input, textarea'))
  }
  await fireEvent.click(view.getByRole('button', { name: 'Edit Fill' }))
  await visit(await view.findByRole('spinbutton', { name: 'Stop' }))
  const timing = render(TransportBar, { context })
  await visit(...timing.container.querySelectorAll<HTMLInputElement>('input[type=number]'))
  const curve = render(EasingEditor, {
    context,
    props: { keyframeIds: ['k'], position: { x: 10, y: 10 }, onClose: () => {} },
  })
  await visit(...curve.container.querySelectorAll('input'))
})

describe('Properties edits', () => {
  it('X, Y, W, H, Rotation, Skew, Scale and the anchor write the transform and size', () => {
    const { number, type, node, undo, view } = setup()
    type(number('X'), '50')
    type(number('Y'), '60')
    expect(node().transform).toMatchObject({ x: 50, y: 60 })
    type(number('W'), '80')
    type(number('H'), '30')
    expect(node()).toMatchObject({ width: 80, height: 30 })
    type(number('Rotation'), '45')
    type(number('Skew'), '10')
    type(number('Scale X'), '2')
    type(number('Scale Y'), '0.5')
    expect(node().transform).toMatchObject({ rotation: 45, skewX: 10, scaleX: 2, scaleY: 0.5 })
    type(view.getByRole('spinbutton', { name: 'Anchor X' }) as HTMLInputElement, '5')
    expect(node().transform.anchorX).toBe(5)
    undo()
    expect(node().transform.anchorX).not.toBe(5)
    undo()
    expect(node().transform.scaleY).toBe(1)
  })

  it('Opacity takes a percentage', () => {
    const { number, type, node, undo } = setup()
    type(number('Opacity'), '40')
    expect(node().opacity).toBeCloseTo(0.4, 6)
    undo()
    expect(node().opacity).toBe(1)
  })

  it('the Fill picker sets a colour by hex or swatch, a gradient with stops, or none', async () => {
    const { view, node, undo } = setup()
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    // the controls load on the first opening
    const hex = (await view.findByRole(
      'textbox',
      { name: /Hex/ },
      { timeout: 15_000 },
    )) as HTMLInputElement
    fireEvent.focus(hex)
    hex.value = '#336699'
    fireEvent.input(hex)
    flushSync()
    expect(node().fill).toEqual({ kind: 'solid', color: '#336699' })
    const swatch = view.container.querySelector<HTMLButtonElement>('.color-swatches button')!
    swatch.click()
    flushSync()
    expect(node().fill).toMatchObject({ kind: 'solid' })
    expect(node().fill).not.toEqual({ kind: 'solid', color: '#336699' })

    const kinds = view.getByRole('group', { name: 'Fill paint type' })
    ;[...kinds.querySelectorAll('button')].find((b) => b.textContent === 'Gradient')!.click()
    flushSync()
    const gradient = () => {
      const fill = node().fill
      if (fill.kind !== 'linear-gradient') throw new Error(`fill is ${fill.kind}`)
      return fill
    }
    expect(gradient().stops).toHaveLength(2)
    view.getByRole('button', { name: '+ Stop' }).click()
    flushSync()
    expect(gradient().stops.map((stop) => stop.offset)).toEqual([0, 0.5, 1])
    const offset = view.getByRole('spinbutton', { name: 'Stop' }) as HTMLInputElement
    fireEvent.focus(offset)
    offset.value = '30'
    fireEvent.input(offset)
    fireEvent.blur(offset)
    flushSync()
    expect(gradient().stops.map((stop) => stop.offset)).toEqual([0, 0.3, 1])
    view.getByRole('button', { name: 'Remove' }).click()
    flushSync()
    expect(gradient().stops).toHaveLength(2)

    ;[...kinds.querySelectorAll('button')].find((b) => b.textContent === 'None')!.click()
    flushSync()
    expect(node().fill).toEqual({ kind: 'none' })
    undo()
    expect(node().fill.kind).toBe('linear-gradient')
  })

  it('the colour field, hue and alpha sliders set the fill colour', async () => {
    const { view, node } = setup()
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const color = () => {
      const fill = node().fill
      return fill.kind === 'solid' ? fill.color : ''
    }
    for (const name of ['setPointerCapture', 'releasePointerCapture'] as const)
      Object.defineProperty(Element.prototype, name, { configurable: true, value: () => {} })
    Object.defineProperty(Element.prototype, 'hasPointerCapture', {
      configurable: true,
      value: () => false,
    })
    const area = await view.findByRole('slider', { name: 'Color' }, { timeout: 15_000 })
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))
    // the top right corner is the full colour of the hue: one channel full, one empty
    fireEvent.pointerDown(area, { pointerId: 1, clientX: 100, clientY: 0 })
    fireEvent.pointerUp(area, { pointerId: 1, clientX: 100, clientY: 0 })
    flushSync()
    expect(color()).toMatch(/^#(?=.*ff)(?=.*00)[\da-f]{6}$/)
    // the bottom is black whatever the hue
    fireEvent.pointerDown(area, { pointerId: 1, clientX: 30, clientY: 100 })
    fireEvent.pointerUp(area, { pointerId: 1, clientX: 30, clientY: 100 })
    flushSync()
    expect(color()).toBe('#000000')
    fireEvent.pointerDown(area, { pointerId: 1, clientX: 100, clientY: 0 })
    fireEvent.pointerUp(area, { pointerId: 1, clientX: 100, clientY: 0 })
    flushSync()
    const hue = view.getByRole('slider', { name: 'Hue' })
    vi.spyOn(hue, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 360, 24))
    fireEvent.pointerDown(hue, { pointerId: 1, clientX: 120, clientY: 12 })
    fireEvent.pointerUp(hue, { pointerId: 1, clientX: 120, clientY: 12 })
    flushSync()
    expect(color()).toBe('#00ff00')
    const alpha = view.getByRole('slider', { name: 'Alpha' })
    vi.spyOn(alpha, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 24))
    fireEvent.pointerDown(alpha, { pointerId: 1, clientX: 50, clientY: 12 })
    fireEvent.pointerUp(alpha, { pointerId: 1, clientX: 50, clientY: 12 })
    flushSync()
    expect(color()).toMatch(/0\.5\)$/)
  })

  it('stroke width, dash offset, cap, join and dash, then Remove stroke', async () => {
    const { view, number, type, node, undo } = setup()
    view.getByRole('button', { name: 'Add stroke' }).click()
    flushSync()
    type(number('Width'), '4')
    type(number('Offset'), '2')
    await pickOption(() => view.getByRole('combobox', { name: 'Cap' }), 'round')
    await pickOption(() => view.getByRole('combobox', { name: 'Join' }), 'bevel')
    const dash = view.getByPlaceholderText('e.g. 8 4') as HTMLInputElement
    dash.value = '8, 4 x -1'
    fireEvent.input(dash)
    fireEvent.blur(dash)
    flushSync()
    expect(node().stroke).toMatchObject({
      width: 4,
      dashOffset: 2,
      cap: 'round',
      join: 'bevel',
      dash: [8, 4],
    })
    view.getByRole('button', { name: 'Remove stroke' }).click()
    flushSync()
    expect(node().stroke).toBeNull()
    undo()
    expect(node().stroke).toMatchObject({ width: 4, dash: [8, 4] })
  })

  it('the Stroke picker sets the stroke colour', async () => {
    const { view, node } = setup()
    view.getByRole('button', { name: 'Add stroke' }).click()
    flushSync()
    view.getByRole('button', { name: 'Edit Stroke' }).click()
    flushSync()
    const hex = (await view.findByRole(
      'textbox',
      { name: /Hex/ },
      { timeout: 15_000 },
    )) as HTMLInputElement
    fireEvent.focus(hex)
    hex.value = '#aa0000'
    fireEvent.input(hex)
    flushSync()
    expect(node().stroke?.paint).toEqual({ kind: 'solid', color: '#aa0000' })
  })

  it('Radius X rounds a rectangle; Radius X and Y size an ellipse', () => {
    const card = setup()
    card.type(card.number('Radius X'), '6')
    expect(card.node()).toMatchObject({ rx: 6 })
    document.body.replaceChildren()
    const oval = setup(createEllipse({ id: 'oval', rx: 10, ry: 10 }))
    oval.type(oval.number('Radius X'), '30')
    oval.type(oval.number('Radius Y'), '15')
    expect(oval.node()).toMatchObject({ rx: 30, ry: 15 })
  })

  it('a text layer takes its content and size', () => {
    const { view, number, type, node } = setup(createText({ id: 'label', text: 'Hi' }))
    type(view.getByRole('textbox', { name: 'Content' }) as HTMLTextAreaElement, 'Hello there')
    type(number('Size'), '48')
    expect(node()).toMatchObject({ text: 'Hello there', fontSize: 48 })
  })

  it('a path takes its data from the Path d field', () => {
    const { view, type, node } = setup(createPath({ id: 'p', d: 'M 0 0 L 10 0' }))
    type(view.getByRole('textbox', { name: 'Path d' }) as HTMLTextAreaElement, 'M 0 0 L 20 20')
    expect(node()).toMatchObject({ d: 'M 0 0 L 20 20' })
  })

  it('a foreign element applies edited markup, sanitised', () => {
    const { view, node } = setup(
      createForeign({ id: 'f', tag: 'switch', markup: '<switch><rect width="4"/></switch>' }),
    )
    const markup = view.getByRole('textbox', { name: 'Markup' }) as HTMLTextAreaElement
    markup.value = '<switch><circle r="9" onclick="alert(1)"/></switch>'
    fireEvent.input(markup)
    flushSync()
    view.getByRole('button', { name: 'Apply' }).click()
    flushSync()
    const after = node()
    expect(after.type === 'foreign' && after.markup).toContain('<circle')
    expect(after.type === 'foreign' && after.markup).not.toContain('onclick')
  })

  it('a web picture typed into the markup is not loaded, and a notice says so once', () => {
    const { editor, view, node } = setup(
      createForeign({ id: 'f', tag: 'switch', markup: '<switch/>' }),
    )
    const toast = vi.spyOn(editor, 'showToast')
    const apply = (text: string) => {
      const markup = view.getByRole('textbox', { name: 'Markup' }) as HTMLTextAreaElement
      markup.value = text
      fireEvent.input(markup)
      flushSync()
      view.getByRole('button', { name: 'Apply' }).click()
      flushSync()
    }
    apply('<switch><image href="https://x.example/a.png"/></switch>')
    const inert = '<image data-gladoffice-href="https://x.example/a.png"/>'
    expect(node()).toMatchObject({ markup: `<switch>${inert}</switch>` })
    apply(`<switch>${inert}<rect width="4"/></switch>`)
    expect(toast.mock.calls).toEqual([[{ key: 'io.svg.linkedPictures', vars: { count: 1 } }]])
  })

  it("in Animate a property's keyframe button keys it at the playhead", () => {
    const { editor, view } = setup()
    enterMode(editor, 'animate')
    editor.playback.seek(500)
    flushSync()
    view.getByRole('button', { name: 'Set Position X keyframe' }).click()
    flushSync()
    const track = editor.document.project.tracks.find(
      (item) => item.nodeId === 'card' && item.property === 'x',
    )
    expect(track?.keyframes.map((key) => [key.time, key.value])).toContainEqual([500, 10])
  })
})

it('Apply keeps the focus once the markup of a kept element is stored, and undo brings the old text back', () => {
  const { view, type, node, undo } = setup(
    createForeign({ id: 'kept', tag: 'text', markup: '<text>Old</text>' }),
  )
  const field = () => view.getByRole('textbox', { name: /markup/i }) as HTMLTextAreaElement
  type(field(), '<text>New</text>')
  const apply = view.getByRole('button', { name: /apply/i })
  apply.focus()
  fireEvent.click(apply)
  flushSync()
  expect(node()).toMatchObject({ markup: '<text>New</text>' })
  expect(document.activeElement).toBe(apply)
  undo()
  expect(field().value).toBe('<text>Old</text>')
})
