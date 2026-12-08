// SPDX-License-Identifier: Apache-2.0
// The colour popover (docs/spec/svg-editor.md, Colour picker).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor, editorContext } from '../../store/editor.svelte'
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts.svelte'
import { makeProject, rect } from '../../bones/testing'
import type { Paint } from '../../model/types'
import { defaultGradient, defaultRadialGradient } from './color'
import ColorPicker from './ColorPicker.svelte'

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function box(top: number, height: number): DOMRect {
  return {
    top,
    bottom: top + height,
    height,
    left: 0,
    right: 100,
    width: 100,
    x: 0,
    y: top,
  } as DOMRect
}

function setup() {
  const container = document.createElement('div')
  document.body.append(container)
  const editor = new Editor({ keyTarget: container })
  editor.document.replaceProject(makeProject({ bones: [], nodes: [rect('card', {})] }), true)
  editor.selection.select(['card'])
  const view = render(ColorPicker, {
    target: container,
    context: editorContext(editor),
    props: { label: 'Fill', paint: { kind: 'solid', color: '#4f8cff' }, onChange: () => {} },
  })
  const trigger = view.getByRole('button', { name: 'Edit Fill' })
  return { editor, view, container, trigger }
}

describe('the colour picker', () => {
  it('the colour popover flips above its swatch when there is no room below', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600)
    const { view, trigger } = setup()
    trigger.getBoundingClientRect = () => box(500, 30)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(320)
    trigger.click()
    flushSync()
    const popover = view.container.querySelector<HTMLElement>('.color-popover')!
    expect(popover.classList.contains('is-above')).toBe(true)
    // room above the swatch: 500 px less the margin, more than it needs
    expect(Number.parseFloat(popover.style.maxHeight)).toBeGreaterThan(320)

    // no room on either side: it scrolls inside itself
    trigger.click()
    flushSync()
    trigger.getBoundingClientRect = () => box(250, 30)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(560)
    trigger.click()
    flushSync()
    const tall = view.container.querySelector<HTMLElement>('.color-popover')!
    // more room below (308 px) than above (238 px): it stays below and scrolls
    expect(tall.classList.contains('is-above')).toBe(false)
    expect(Number.parseFloat(tall.style.maxHeight)).toBe(308)
  })

  it('Escape in the colour picker closes it and keeps the selection', () => {
    const { editor, view, container, trigger } = setup()
    // the editor's own shortcuts, where Escape clears the selection
    const stop = $effect.root(() => useKeyboardShortcuts(editor))
    try {
      trigger.click()
      flushSync()
      const popover = view.container.querySelector<HTMLElement>('.color-popover')!
      const tab = popover.querySelector('button') as HTMLElement
      tab.focus()
      fireEvent.keyDown(tab, { key: 'Escape' })
      flushSync()
      expect(view.container.querySelector('.color-popover')).toBeNull()
      expect(editor.selection.selectedIds).toEqual(['card'])
      expect(document.activeElement).toBe(trigger)
      // a second Escape, outside the picker, clears the selection as before
      fireEvent.keyDown(container, { key: 'Escape' })
      expect(editor.selection.selectedIds).toEqual([])
    } finally {
      stop()
    }
  })

  it('the gradient has an Angle field with presets in place of From and To', () => {
    const changes: Paint[] = []
    const view = render(ColorPicker, {
      context: editorContext(new Editor()),
      props: {
        label: 'Fill',
        paint: defaultGradient('#4f8cff'),
        box: { x: 0, y: 0, width: 200, height: 100 },
        onChange: (paint: Paint) => changes.push(paint),
      },
    })
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const angle = view.getByRole('spinbutton', { name: 'Angle' }) as HTMLInputElement
    expect(angle.value).toBe('0')
    const unit = document.getElementById(angle.getAttribute('aria-describedby') ?? '')
    expect(unit?.textContent).toBe('°')
    expect(view.queryByText(/From X|To Y/)).toBeNull()
    const presets = view.getByRole('group', { name: 'Angle presets' })
    expect([...presets.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      '0°',
      '45°',
      '90°',
      '135°',
      '180°',
      '225°',
      '270°',
      '315°',
    ])
    view.getByRole('button', { name: '90°' }).click()
    expect(changes.at(-1)).toMatchObject({ from: { x: 100, y: 0 }, to: { x: 100, y: 100 } })
    fireEvent.focus(angle)
    angle.value = '180'
    fireEvent.input(angle)
    fireEvent.blur(angle)
    expect(changes.at(-1)).toMatchObject({ from: { x: 200, y: 50 }, to: { x: 0, y: 50 } })
  })

  it('closing the popover from its swatch keeps the focus on the swatch', () => {
    const { trigger } = setup()
    trigger.focus()
    trigger.click()
    flushSync()
    trigger.click()
    flushSync()
    expect(document.activeElement).toBe(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })

  it('a number typed and not left is sent when a click outside closes the popover', () => {
    const changes: Paint[] = []
    const view = render(ColorPicker, {
      context: editorContext(new Editor()),
      props: {
        label: 'Fill',
        paint: defaultGradient('#4f8cff'),
        box: { x: 0, y: 0, width: 200, height: 100 },
        onChange: (paint: Paint) => changes.push(paint),
      },
    })
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const angle = view.getByRole('spinbutton', { name: 'Angle' }) as HTMLInputElement
    angle.focus()
    angle.value = '180'
    fireEvent.input(angle)
    // the popover blurs the field before closing: Firefox would remove it with no blur
    fireEvent.pointerDown(document.body)
    flushSync()
    expect(view.queryByRole('spinbutton', { name: 'Angle' })).toBeNull()
    expect(changes.at(-1)).toMatchObject({ from: { x: 200, y: 50 }, to: { x: 0, y: 50 } })
  })

  it("Radial in the Fill picker centres a gradient in the shape's box", () => {
    const changes: Paint[] = []
    const view = render(ColorPicker, {
      context: editorContext(new Editor()),
      props: {
        label: 'Fill',
        paint: { kind: 'solid', color: '#336699' },
        box: { x: 0, y: 0, width: 200, height: 100 },
        onChange: (paint: Paint) => changes.push(paint),
      },
    })
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    const tabs = view.getByRole('group', { name: 'Fill paint type' })
    expect([...tabs.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      'None',
      'Solid',
      'Gradient',
      'Radial',
    ])
    view.getByRole('button', { name: 'Radial' }).click()
    expect(changes.at(-1)).toEqual(
      defaultRadialGradient('#336699', { x: 0, y: 0, width: 200, height: 100 }),
    )
    expect(changes.at(-1)).toMatchObject({ center: { x: 100, y: 50 }, radius: 100 })
  })

  it('the radial centre and radius fields edit the gradient', () => {
    const changes: Paint[] = []
    const paint = defaultRadialGradient('#4f8cff', { x: 0, y: 0, width: 80, height: 40 })
    const view = render(ColorPicker, {
      context: editorContext(new Editor()),
      props: { label: 'Fill', paint, onChange: (next: Paint) => changes.push(next) },
    })
    expect(view.getByRole('button', { name: 'Edit Fill' }).textContent).toContain('Radial gradient')
    view.getByRole('button', { name: 'Edit Fill' }).click()
    flushSync()
    expect(view.queryByRole('spinbutton', { name: 'Angle' })).toBeNull()
    // the stop ramp and stop controls of the linear gradient
    expect(view.getByRole('button', { name: 'Select gradient stop 2' })).toBeTruthy()
    expect(view.getByRole('spinbutton', { name: 'Stop' })).toBeTruthy()
    const field = (name: string) => view.getByRole('spinbutton', { name }) as HTMLInputElement
    const unit = (name: string) =>
      field(name).closest('.property-input-wrap')?.querySelector('.property-suffix')?.textContent
    // docs/spec/shell.md, Units inside number fields
    expect(['Stop', 'Center X', 'Center Y', 'Radius'].map(unit)).toEqual(['%', 'px', 'px', 'px'])
    expect([field('Center X').value, field('Center Y').value, field('Radius').value]).toEqual([
      '40',
      '20',
      '40',
    ])
    fireEvent.focus(field('Center X'))
    field('Center X').value = '12.5'
    fireEvent.input(field('Center X'))
    fireEvent.blur(field('Center X'))
    expect(changes.at(-1)).toMatchObject({ center: { x: 12.5, y: 20 }, radius: 40 })
    field('Center Y').value = '7'
    fireEvent.input(field('Center Y'))
    fireEvent.blur(field('Center Y'))
    expect(changes.at(-1)).toMatchObject({ center: { x: 40, y: 7 } })
    field('Radius').value = '60'
    fireEvent.input(field('Radius'))
    fireEvent.blur(field('Radius'))
    expect(changes.at(-1)).toMatchObject({ radius: 60 })
    // a radius of 0 or less is not a circle: nothing is sent
    const count = changes.length
    field('Radius').value = '0'
    fireEvent.input(field('Radius'))
    fireEvent.blur(field('Radius'))
    expect(changes).toHaveLength(count)
  })
})

describe('loading', () => {
  it('the colour controls load on the first opening', async () => {
    const { view, trigger } = setup()
    // nothing of the square, bars or hex field before the popover opens
    expect(view.queryByRole('slider')).toBeNull()
    trigger.click()
    flushSync()
    // the first import compiles the chunk: give it time on a loaded machine
    expect(await view.findByRole('slider', { name: 'Hue' }, { timeout: 15_000 })).toBeTruthy()
    expect(view.getByRole('textbox', { name: 'Hex' })).toBeTruthy()
  })
})
