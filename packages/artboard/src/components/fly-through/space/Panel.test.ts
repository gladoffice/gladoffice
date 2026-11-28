// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { beforeEach, describe, expect, it } from 'vitest'
import { resolveSpace } from '../../../fly-through/space/resolve'
import { editor } from '../../../store/editorStore.svelte'
import type { SpaceFlyThrough } from '../../../types-fly-through'
import { createDocument } from '../../../utils/factory'
import Panel from './Panel.svelte'
import { flyThroughView } from '../state.svelte'

const space = () => editor.doc.flyThrough as SpaceFlyThrough
const resolved = () => resolveSpace(['a', 'b', 'c'].map((id) => space().stops?.[id] ?? {}))

beforeEach(() => {
  const doc = createDocument({ width: 1920, height: 1080 })
  const first = doc.pages[0]!
  doc.pages = ['a', 'b', 'c'].map((id) => ({ ...first, id, elements: [] }))
  doc.flyThrough = {
    kind: 'space',
    stops: {
      a: { board: { at: [0, 75, 0], turn: [0, 0, 15], scale: 1.25 } },
      b: { duration: 2200 },
    },
    environment: { sky: 'dusk', stars: 0.5 },
  }
  editor.loadDoc(doc)
})

function panel() {
  return render(Panel, { props: { target: {}, stop: 'b' } })
}

describe('3D space panel', () => {
  it('the map shows a dot a board and dragging one moves the board, one undo step', async () => {
    const { container, getByRole } = panel()
    const svg = getByRole('group', { name: 'Map' })
    svg.getBoundingClientRect = () => new DOMRect(0, 0, 200, 260)
    const a = getByRole('button', { name: 'Stop 1' })
    const b = getByRole('button', { name: 'Stop 2' })
    const c = getByRole('button', { name: 'Stop 3' })
    expect([...container.querySelectorAll('[data-space-stop]')]).toEqual([a, b, c])
    expect(b.textContent?.trim()).toBe('2')
    expect(b.getAttribute('tabindex')).toBe('0')
    expect(b.getAttribute('aria-current')).toBe('true')
    expect(a.getAttribute('aria-current')).toBeNull()
    expect(svg.querySelector('path')!.getAttribute('d')).toMatch(/^M.+L/)

    const aDot = a.querySelector('circle')!
    const bDot = b.querySelector('circle')!
    const cDot = c.querySelector('circle')!
    const x = Number(bDot.getAttribute('cx'))
    const y = Number(bDot.getAttribute('cy'))
    const top = Number(cDot.getAttribute('cy'))
    const bottom = Number(aDot.getAttribute('cy'))
    const perPx = 3000 / (y - top)
    expect(bottom).toBeGreaterThan(y)
    expect(y).toBeGreaterThan(top)
    const facing = b.querySelector('line')!
    expect(Number(facing.getAttribute('x2'))).toBeCloseTo(x)
    expect(Number(facing.getAttribute('y2'))).toBeGreaterThan(y)

    const past = editor.past.length
    await fireEvent.pointerDown(b, { button: 0, clientX: x, clientY: y, pointerId: 1 })
    await fireEvent.pointerMove(b, { clientX: x + 20, clientY: y - 10, pointerId: 1 })
    await fireEvent.pointerMove(b, { clientX: x + 40, clientY: y - 15, pointerId: 1 })
    expect(editor.past.length).toBe(past)
    expect(Number(aDot.getAttribute('cy'))).toBeCloseTo(bottom)
    expect(Number(bDot.getAttribute('cx'))).toBeCloseTo(x + 40)
    expect(Number(bDot.getAttribute('cy'))).toBeCloseTo(y - 15)
    expect(Number(cDot.getAttribute('cy'))).toBeCloseTo(top - 15)

    await fireEvent.pointerUp(b, { pointerId: 1 })
    expect(editor.past.length).toBe(past + 1)
    const board = space().stops!.b!.board!
    expect(board.at[0]).toBeCloseTo(40 * perPx)
    expect(board.at[1]).toBe(75)
    expect(board.at[2]).toBeCloseTo(-3000 - 15 * perPx)
    expect(board.turn).toEqual([0, 0, 15])
    expect(board.scale).toBe(1.25)
    expect(resolved()[2]!.board.at[0]).toBeCloseTo(board.at[0])

    flushSync(() => editor.undo())
    expect(space().stops!.b).toEqual({ duration: 2200 })
    expect(Number(bDot.getAttribute('cx'))).toBeCloseTo(x)

    await fireEvent.keyDown(b, { key: 'ArrowRight' })
    expect(space().stops!.b!.board!.at).toEqual([100, 75, -3000])
    expect(editor.past.length).toBe(past + 1)
    await fireEvent.keyDown(b, { key: 'ArrowUp', shiftKey: true })
    expect(space().stops!.b!.board!.at).toEqual([100, 75, -3500])
    expect(editor.past.length).toBe(past + 2)
  })

  it("the board numbers write the stop's board and Default place clears it", async () => {
    const { getByRole } = panel()
    const input = getByRole('textbox', { name: 'Turn Y' }) as HTMLInputElement
    const reset = getByRole('button', { name: 'Default place' }) as HTMLButtonElement
    expect(reset.disabled).toBe(true)
    expect(input.value).toBe('0')

    const past = editor.past.length
    await fireEvent.input(input, { target: { value: '30' } })
    await fireEvent.blur(input)
    expect(space().stops!.b!.board).toEqual({ at: [0, 75, -3000], turn: [0, 30, 15], scale: 1.25 })
    expect(editor.past.length).toBe(past + 1)
    expect(reset.disabled).toBe(false)

    await fireEvent.click(reset)
    expect(space().stops!.b).toEqual({ duration: 2200 })
    expect(input.value).toBe('0')
    expect(reset.disabled).toBe(true)
    expect(editor.past.length).toBe(past + 2)
  })

  it('the Board Shape choice sets the current stop and None clears it, one undo step each', async () => {
    const { getByRole } = panel()
    const select = getByRole('combobox', { name: 'Shape' }) as HTMLSelectElement
    expect([...select.options].map((option) => option.text)).toEqual([
      'Rounded',
      'Rectangle',
      'Circle',
      'None',
    ])
    expect(select.value).toBe('none')

    const past = editor.past.length
    await fireEvent.change(select, { target: { value: 'circle' } })
    expect(space().stops!.b).toEqual({ duration: 2200, shape: 'circle' })
    expect(editor.past.length).toBe(past + 1)

    await fireEvent.change(select, { target: { value: 'none' } })
    expect(space().stops!.b).toEqual({ duration: 2200 })
    expect(editor.past.length).toBe(past + 2)
    flushSync(() => editor.undo())
    expect(select.value).toBe('circle')
  })

  it('Frame the board clears the view', async () => {
    const { getByRole } = panel()
    const input = getByRole('textbox', { name: 'Eye x' }) as HTMLInputElement
    const fov = getByRole('textbox', { name: 'Field of view' }) as HTMLInputElement
    const reset = getByRole('button', { name: 'Frame the board' }) as HTMLButtonElement
    const { view } = resolved()[1]!
    expect(reset.disabled).toBe(true)
    expect(input.value).toBe('0')

    const past = editor.past.length
    await fireEvent.input(input, { target: { value: '800' } })
    await fireEvent.blur(input)
    expect(space().stops!.b!.view).toEqual({ ...view, eye: [800, view.eye[1], view.eye[2]] })
    await fireEvent.input(fov, { target: { value: '120' } })
    await fireEvent.blur(fov)
    expect(fov.value).toBe('100')
    expect(space().stops!.b!.view!.fov).toBe(100)
    expect(editor.past.length).toBe(past + 2)
    expect(reset.disabled).toBe(false)

    await fireEvent.click(reset)
    expect(space().stops!.b!.view).toBeUndefined()
    expect(input.value).toBe('0')
    expect(fov.value).toBe(String(view.fov))
    expect(reset.disabled).toBe(true)
    expect(editor.past.length).toBe(past + 3)
  })

  it('Show other slides off sets fade', async () => {
    flushSync(() => editor.loadDoc({ ...editor.doc, flyThrough: { ...space(), show: 'future' } }))
    const { getByRole } = panel()
    const checkbox = getByRole('checkbox', { name: 'Show other slides' }) as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    expect(space().show).toBe('future')

    const past = editor.past.length
    await fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(false)
    expect(space().show).toBe('fade')
    await fireEvent.click(checkbox)
    expect(checkbox.checked).toBe(true)
    expect(space()).not.toHaveProperty('show')
    expect(editor.past.length).toBe(past + 2)
  })

  it('the Add planet menu adds a planet once, named in the object list', async () => {
    const { getByRole } = panel()
    const select = getByRole('combobox', { name: 'Add planet' }) as HTMLSelectElement
    expect([...select.options].map((o) => o.text)).toEqual([
      'Add planet',
      'Mercury',
      'Venus',
      'Mars',
      'Jupiter',
      'Saturn',
      'Uranus',
      'Neptune',
    ])
    await fireEvent.change(select, { target: { value: 'saturn' } })
    expect(space().objects?.map((o) => o.body)).toEqual(['saturn'])
    expect(select.value).toBe('')
    expect(getByRole('button', { name: 'Saturn' })).toBeTruthy()
    const saturn = [...select.options].find((o) => o.value === 'saturn')!
    expect(saturn.disabled).toBe(true)
  })

  it('the scenery select sets the theme', async () => {
    const { getByRole } = panel()
    const select = getByRole('combobox', { name: 'Scenery' }) as HTMLSelectElement
    expect([...select.options].map((o) => [o.value, o.text])).toEqual([
      ['', 'None'],
      ['neon', 'Neon'],
      ['sunset', 'Sunset'],
      ['night', 'Night'],
      ['snow', 'Snow'],
      ['circuit', 'Circuit'],
      ['ice-forest', 'Forest ice track'],
      ['ice-alpine', 'Alpine ice track'],
      ['ice-night', 'Floodlit ice track'],
      ['ice-oval', 'Ice oval'],
    ])
    expect(select.value).toBe('')

    const past = editor.past.length
    await fireEvent.change(select, { target: { value: 'ice-night' } })
    expect(space().environment).toEqual({ sky: 'dusk', stars: 0.5, theme: 'ice-night' })
    await fireEvent.change(select, { target: { value: '' } })
    expect(space().environment).toEqual({ sky: 'dusk', stars: 0.5 })
    expect(editor.past.length).toBe(past + 2)
  })

  it('Add camera stop here adds an empty slide seeing the editor view, one undo step', async () => {
    const view = { eye: [100, 2000, 9000] as const, target: [0, 0, -3000] as const, fov: 50 }
    flyThroughView.spaceView = 'orbit'
    flyThroughView.readOrbitCamera = () => ({
      eye: [...view.eye],
      target: [...view.target],
      fov: view.fov,
    })
    const { container } = panel()
    const past = editor.past.length
    await fireEvent.click(container.querySelector('[data-space-add="camera"]')!)
    expect(editor.past.length).toBe(past + 1)
    const added = editor.doc.pages[1]!
    expect(editor.doc.pages).toHaveLength(4)
    expect(added.elements).toEqual([])
    expect(editor.pageIndex).toBe(1)
    expect(space().stops![added.id]).toEqual({
      camera: true,
      view: { ...view, eye: [...view.eye], target: [...view.target] },
    })
    // the map has no dot for it: a camera stop has no board
    expect(container.querySelector(`[data-space-stop="${added.id}"]`)).toBeNull()
    editor.undo()
    expect(editor.documentNow.pages).toHaveLength(3)
    flyThroughView.reset()
  })
})
