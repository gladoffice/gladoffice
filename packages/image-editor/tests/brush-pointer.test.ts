// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The brushes on the canvas (docs/spec/image-editor.md, Brush options UI › The preset picker,
// Keys and pointer; Pen, finger and mouse): the Alt+right-drag that sizes the brush, palm
// rejection after a pen, and the preset picker at a right-click.
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { found, mountEditor, stubBrowser } from './harness'

interface Press {
  x: number
  y: number
  id?: number
  type?: 'mouse' | 'pen' | 'touch'
  button?: number
  buttons?: number
  alt?: boolean
  ctrl?: boolean
  at?: number
}

/** a pointer event on the canvas at window (x, y); `at` its time stamp */
function pointer(canvas: HTMLElement, kind: string, p: Press) {
  const event = new PointerEvent(kind, {
    clientX: p.x,
    clientY: p.y,
    button: kind === 'pointermove' ? -1 : (p.button ?? 0),
    buttons: kind === 'pointerup' ? 0 : (p.buttons ?? 1),
    pointerId: p.id ?? 1,
    pointerType: p.type ?? 'mouse',
    pressure: p.type === 'pen' ? 0.5 : 0,
    altKey: !!p.alt,
    ctrlKey: !!p.ctrl,
    bubbles: true,
  })
  if (p.at !== undefined) Object.defineProperty(event, 'timeStamp', { value: p.at })
  canvas.dispatchEvent(event)
}

async function editor() {
  const mounted = mountEditor()
  const canvas = mounted.$('[data-pe-canvas]')!
  const ctx = mounted.component.context()
  const brush = ctx.brush as unknown as { size: number; hardness: number }
  // the drag's code loads with the brush cursor, just after the first open
  await vi.dynamicImportSettled()
  const steps = () => mounted.doc.history.position
  /** the window place of picture pixel (x, y) */
  const P = (x: number, y: number) => ({
    x: ctx.view.x + x * ctx.view.zoom,
    y: ctx.view.y + y * ctx.view.zoom,
  })
  return { ...mounted, canvas, ctx, brush, steps, P }
}

describe('the brushes on the canvas', () => {
  beforeEach(stubBrowser)
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('Alt and a right-drag change the size sideways and the hardness up and down', async () => {
    const { canvas, ctx, brush, steps, unmount, component } = await editor()
    const { size, hardness } = brush
    const zoom = ctx.view.zoom
    const right = { button: 2, buttons: 2, alt: true }
    pointer(canvas, 'pointerdown', { x: 100, y: 100, ...right })
    pointer(canvas, 'pointermove', { x: 110, y: 100, ...right })
    expect(brush.size).toBe(Math.round(size + 20 / zoom))
    expect(brush.hardness).toBe(hardness)
    pointer(canvas, 'pointermove', { x: 110, y: 80, ...right })
    expect(brush.hardness).toBe(Math.min(100, hardness + 10))
    pointer(canvas, 'pointermove', { x: 110, y: 140, ...right })
    expect(brush.hardness).toBe(hardness - 20)
    // another pointer neither changes nor ends it
    const other = { id: 5, type: 'touch' as const }
    pointer(canvas, 'pointerdown', { x: 300, y: 300, ...other })
    pointer(canvas, 'pointermove', { x: 10, y: 10, ...other })
    pointer(canvas, 'pointerup', { x: 10, y: 10, ...other })
    expect([brush.size, brush.hardness]).toEqual([Math.round(size + 20 / zoom), hardness - 20])
    pointer(canvas, 'pointermove', { x: 100, y: 140, ...right })
    expect(brush.size).toBe(size)
    pointer(canvas, 'pointerup', { x: 100, y: 140, ...right })
    await waitFor(() => expect(component.held()).toBe(false))
    // the drag paints nothing and is no step
    expect(steps()).toBe(0)
    unmount()
  })

  it('Ctrl+Alt and a drag do it too (Ctrl+Option on macOS)', async () => {
    const { canvas, ctx, brush, steps, unmount } = await editor()
    const { size } = brush
    const press = { ctrl: true, alt: true }
    pointer(canvas, 'pointerdown', { x: 100, y: 100, ...press })
    pointer(canvas, 'pointermove', { x: 90, y: 100, ...press })
    pointer(canvas, 'pointerup', { x: 90, y: 100, ...press })
    expect(brush.size).toBe(Math.max(1, Math.round(size - 20 / ctx.view.zoom)))
    expect(steps()).toBe(0)
    unmount()
  })

  it('after a pen has pressed, a finger pans instead of painting', async () => {
    const { $, canvas, ctx, steps, unmount, P } = await editor()
    const pen = { type: 'pen' as const, id: 2 }
    pointer(canvas, 'pointerdown', { ...P(10, 15), ...pen, at: 1000 })
    pointer(canvas, 'pointermove', { ...P(20, 15), ...pen, at: 1010 })
    pointer(canvas, 'pointerup', { ...P(20, 15), ...pen, at: 1020 })
    await waitFor(() => expect(steps()).toBe(1))
    const finger = { type: 'touch' as const, id: 3 }
    const { x, y } = ctx.view
    pointer(canvas, 'pointerdown', { x: 100, y: 100, ...finger, at: 2000 })
    pointer(canvas, 'pointermove', { x: 130, y: 120, ...finger, at: 2010 })
    expect([ctx.view.x - x, ctx.view.y - y]).toEqual([30, 20])
    // a pen hovering beside it does not move it
    pointer(canvas, 'pointermove', { x: 300, y: 300, type: 'pen', id: 2, buttons: 0, at: 2015 })
    expect([ctx.view.x - x, ctx.view.y - y]).toEqual([30, 20])
    pointer(canvas, 'pointerup', { x: 130, y: 120, ...finger, at: 2020 })
    await Promise.resolve()
    expect(steps()).toBe(1)
    // nor does a finger's long press open the preset picker
    await found($, '[data-pe-brush-preset]', 5000)
    canvas.dispatchEvent(
      new PointerEvent('contextmenu', {
        pointerType: 'touch',
        clientX: 90,
        clientY: 90,
        bubbles: true,
      }),
    )
    await new Promise((done) => setTimeout(done, 50))
    expect($('[data-pe-preset-picker]')).toBeNull()
    unmount()
  })

  it('a touch while the pen is down or within 500 ms of its lift is ignored', async () => {
    const { canvas, ctx, steps, unmount, P } = await editor()
    const pen = { type: 'pen' as const, id: 2 }
    const palm = { type: 'touch' as const, id: 3 }
    pointer(canvas, 'pointerdown', { ...P(10, 15), ...pen, at: 1000 })
    pointer(canvas, 'pointerdown', { x: 60, y: 160, ...palm, at: 1005 })
    pointer(canvas, 'pointermove', { ...P(20, 15), ...pen, at: 1010 })
    pointer(canvas, 'pointermove', { x: 70, y: 170, ...palm, at: 1012 })
    // the palm's lift does not end the pen's stroke
    pointer(canvas, 'pointerup', { x: 70, y: 170, ...palm, at: 1015 })
    pointer(canvas, 'pointermove', { ...P(30, 15), ...pen, at: 1020 })
    pointer(canvas, 'pointerup', { ...P(30, 15), ...pen, at: 1030 })
    await waitFor(() => expect(steps()).toBe(1))
    // just after the lift a touch neither pans nor paints
    const view = { ...ctx.view }
    pointer(canvas, 'pointerdown', { ...P(10, 25), ...palm, id: 4, at: 1400 })
    pointer(canvas, 'pointermove', { ...P(30, 25), ...palm, id: 4, at: 1410 })
    pointer(canvas, 'pointerup', { ...P(30, 25), ...palm, id: 4, at: 1420 })
    await Promise.resolve()
    expect(ctx.view).toEqual(view)
    expect(steps()).toBe(1)
    unmount()
  })

  it("a pen ends a finger's pan and that finger stays ignored", async () => {
    const { canvas, ctx, steps, unmount, P } = await editor()
    const pen = { type: 'pen' as const, id: 2 }
    // a pen once, long ago: fingers pan
    pointer(canvas, 'pointerdown', { ...P(5, 5), ...pen, at: 100 })
    pointer(canvas, 'pointerup', { ...P(5, 5), ...pen, at: 110 })
    await waitFor(() => expect(steps()).toBe(1))
    const palm = { type: 'touch' as const, id: 3 }
    pointer(canvas, 'pointerdown', { x: 60, y: 160, ...palm, at: 5000 })
    pointer(canvas, 'pointerdown', { ...P(10, 15), ...pen, at: 5010 })
    const view = { ...ctx.view }
    pointer(canvas, 'pointermove', { x: 80, y: 190, ...palm, at: 5020 })
    pointer(canvas, 'pointermove', { ...P(25, 15), ...pen, at: 5030 })
    expect(ctx.view).toEqual(view)
    pointer(canvas, 'pointerup', { x: 80, y: 190, ...palm, at: 5040 })
    pointer(canvas, 'pointerup', { ...P(25, 15), ...pen, at: 5050 })
    await waitFor(() => expect(steps()).toBe(2))
    unmount()
  })

  it('a right-click opens the preset picker at the pointer, and not after an Alt+right-drag', async () => {
    const { $, canvas, unmount } = await editor()
    // the Preset button, whose picker it is, loads at an idle moment after the first open
    await found($, '[data-pe-brush-preset]', 5000)
    const right = { button: 2, buttons: 2, alt: true }
    pointer(canvas, 'pointerdown', { x: 100, y: 100, ...right })
    await fireEvent.contextMenu(canvas, { clientX: 100, clientY: 100, altKey: true })
    pointer(canvas, 'pointerup', { x: 100, y: 100, ...right })
    await Promise.resolve()
    expect($('[data-pe-preset-picker]')).toBeNull()

    pointer(canvas, 'pointerdown', { x: 120, y: 90, button: 2, buttons: 2 })
    await fireEvent.contextMenu(canvas, { clientX: 120, clientY: 90 })
    const picker = await found($, '[data-pe-preset-picker]', 5000)
    expect(picker.style.left).toBe('120px')
    expect(picker.style.top).toBe('90px')
    // the current preset has the focus; the keys are the picker's own
    await waitFor(() =>
      expect(document.activeElement?.getAttribute('data-pe-preset')).toBe('round'),
    )
    await fireEvent.keyDown(document.activeElement!, { key: 'Escape', bubbles: true })
    await waitFor(() => expect($('[data-pe-preset-picker]')).toBeNull())
    expect(document.activeElement).toBe(canvas)
    unmount()
  })
})
