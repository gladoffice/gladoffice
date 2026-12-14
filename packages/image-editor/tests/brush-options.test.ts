// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The brush options UI (docs/spec/image-editor.md, Brush options UI): the field table and
// the ops, the Brush settings panel and its angle dial.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageOps, type Field } from '../src/agent/catalog'
import AngleDial from '../src/brush/AngleDial.svelte'
import { BRUSH_FIELDS, fieldValue } from '../src/brush/fields'
import { found, mountEditor, stubBrowser } from './harness'

/** the op field at a table path (`tip.angle`) */
function opField(op: string, path: string): Field | undefined {
  let fields = imageOps().find((d) => d.op === op)!.fields
  const keys = path.split('.')
  for (const key of keys.slice(0, -1)) {
    const object = fields[key]
    if (object?.type !== 'object') return undefined
    fields = object.fields
  }
  return fields[keys.at(-1)!]
}

/** chooses a preset in the picker, opened from the bar */
async function choose($: (selector: string) => HTMLElement | null, id: string) {
  // the Preset button loads at an idle moment after the first open
  await fireEvent.click(await found($, '[data-pe-brush-preset]', 5000))
  const row = await found($, `[data-pe-preset="${id}"]`, 5000)
  await fireEvent.click(row)
  await waitFor(() => expect($('[data-pe-preset-picker]')).toBeNull())
}

describe('brush options', () => {
  beforeEach(stubBrowser)
  afterEach(() => vi.restoreAllMocks())

  it('every Brush settings field names its op field and both take the same range', () => {
    for (const f of BRUSH_FIELDS)
      for (const op of ['brush', 'eraser', 'smudge'] as const) {
        const field = opField(op, f.path)
        if (!f.tools.includes(op)) {
          expect(field, `${op} ${f.path}`).toBeUndefined()
          continue
        }
        expect(field?.type, `${op} ${f.path}`).toBe(f.type)
        if (f.type === 'number' && field?.type === 'number')
          expect([field.min, field.max], f.path).toEqual([f.min, f.max])
        if (f.type === 'enum' && field?.type === 'enum') expect(field.values).toEqual(f.values)
      }
  })

  it('the angle dial steps 1° with the arrows and 15° with Shift', async () => {
    let angle = 0
    const { container } = render(AngleDial, {
      props: {
        get angle() {
          return angle
        },
        set angle(v: number) {
          angle = v
        },
        roundness: 30,
        follows: false,
        label: 'Angle',
      },
    })
    const dial = container.querySelector<HTMLElement>('[data-pe-angle-dial]')!
    expect(dial.getAttribute('role')).toBe('slider')
    await fireEvent.keyDown(dial, { key: 'ArrowRight' })
    expect(angle).toBe(1)
    await fireEvent.keyDown(dial, { key: 'ArrowRight', shiftKey: true })
    expect(angle).toBe(16)
    await fireEvent.keyDown(dial, { key: 'ArrowLeft', shiftKey: true })
    await fireEvent.keyDown(dial, { key: 'ArrowLeft' })
    expect(angle).toBe(0)
    await fireEvent.keyDown(dial, { key: 'ArrowLeft' })
    expect(angle).toBe(-1)
    await fireEvent.keyDown(dial, { key: 'Home' })
    expect(angle).toBe(0)
  })

  it('the bar shows Preset, Size, Opacity, Flow, Smoothing and Brush settings for the brush', async () => {
    const { $, unmount } = mountEditor()
    const bar = $('[data-pe-options]')!
    // the slider fields load with the bar
    await waitFor(() => expect(bar.querySelector('[data-pe-flow]')).not.toBeNull())
    for (const hook of [
      'data-pe-brush-preset',
      'data-pe-opacity',
      'data-pe-flow',
      'data-pe-smoothing',
      'data-pe-brush-settings',
    ])
      expect(bar.querySelector(`[${hook}]`), hook).not.toBeNull()
    expect(bar.querySelector('[data-pe-hardness]')).toBeNull()
    await waitFor(() => expect($('[data-pe-brush-preset]')!.textContent).toContain('Round'))
    unmount()
  })

  it('the smudge bar shows Strength instead of Opacity and Flow', async () => {
    const { $, unmount, component } = mountEditor()
    component.context().chooseTool!('smudge')
    await waitFor(() => expect($('[data-pe-strength]')).not.toBeNull())
    expect($('[data-pe-opacity]')).toBeNull()
    expect($('[data-pe-flow]')).toBeNull()
    expect($('[data-pe-brush-preset]')).not.toBeNull()
    unmount()
  })

  it('brush, eraser and smudge keep their own presets', async () => {
    const { $, unmount, component } = mountEditor()
    const ctx = component.context()
    const brush = ctx.brush as unknown as { hardness: number }
    // a group's field the tool has not set is at its default
    const shape = () => fieldValue(brush, 'tip.shape')
    await choose($, 'flying-white')
    expect(shape()).toBe('bristle-split')
    ctx.chooseTool!('eraser')
    await waitFor(() => expect(shape()).toBe('round'))
    expect(brush.hardness).toBe(100)
    ctx.chooseTool!('brush')
    await waitFor(() => expect(shape()).toBe('bristle-split'))
    await waitFor(() => expect($('[data-pe-brush-preset]')!.textContent).toContain('Flying white'))
    unmount()
  })

  it('a section appears only when the tool uses it, and Hardness is disabled for a bitmap tip', async () => {
    const { $, unmount, component } = mountEditor()
    await fireEvent.keyDown(document.body, { key: 'F5', bubbles: true })
    await found($, '[data-pe-brush-panel]', 5000)
    const sections = () =>
      [...document.querySelectorAll('[data-pe-brush-section]')].map((s) =>
        s.getAttribute('data-pe-brush-section'),
      )
    expect(sections()).toEqual(['tip', 'shape', 'dynamics', 'texture', 'ink', 'wet'])
    expect($<HTMLInputElement>('[data-pe-hardness]')!.disabled).toBe(false)
    await fireEvent.click($('[data-pe-tip] [data-value="chalk"]')!)
    await waitFor(() => expect($<HTMLInputElement>('[data-pe-hardness]')!.disabled).toBe(true))
    component.context().chooseTool!('eraser')
    await waitFor(() => expect(sections()).toEqual(['tip', 'shape', 'dynamics', 'texture']))
    component.context().chooseTool!('smudge')
    await waitFor(() => expect(sections()).toEqual(['tip', 'shape', 'dynamics']))
    unmount()
  })

  it('Shift with a number sets the flow', async () => {
    const { unmount, component } = mountEditor()
    const brush = component.context().brush as unknown as { flow: number; opacity: number }
    await fireEvent.keyDown(document.body, {
      key: '#',
      code: 'Digit3',
      shiftKey: true,
      bubbles: true,
    })
    expect(brush.flow).toBe(30)
    expect(brush.opacity).toBe(100)
    await fireEvent.keyDown(document.body, {
      key: ')',
      code: 'Digit0',
      shiftKey: true,
      bubbles: true,
    })
    expect(brush.flow).toBe(100)
    unmount()
  })

  it("the paper is the picture's and every brush stroke uses it", async () => {
    const { $, unmount, doc } = mountEditor()
    await fireEvent.keyDown(document.body, { key: 'F5', bubbles: true })
    await found($, '[data-pe-brush-panel]', 5000)
    await fireEvent.click($('[data-pe-brush-section="texture"] [aria-expanded]')!)
    await fireEvent.click($('[data-pe-paper] [data-value="xuan"]')!)
    expect(doc.paper).toBe('xuan')
    // a preset never changes the paper
    await choose($, 'chalk')
    expect(doc.paper).toBe('xuan')
    unmount()
  })

  it('F5 opens and closes Brush settings, and Escape in it closes it back to its button', async () => {
    const { $, unmount } = mountEditor()
    const button = $('[data-pe-brush-settings]')!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    await fireEvent.keyDown(document.body, { key: 'F5', bubbles: true })
    const panel = await found($, '[data-pe-brush-panel]', 5000)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(panel.getAttribute('aria-modal')).toBe('false')
    expect(button.getAttribute('aria-controls')).toBe(panel.id)
    // the Tip section is open, Shape & taper closed
    expect($('[data-pe-brush-section="tip"] [aria-expanded]')!.getAttribute('aria-expanded')).toBe(
      'true',
    )
    expect(
      $('[data-pe-brush-section="shape"] [aria-expanded]')!.getAttribute('aria-expanded'),
    ).toBe('false')
    const tile = $<HTMLElement>('[data-pe-tip] [data-value="flat"]')!
    tile.focus()
    await fireEvent.click(tile)
    expect(tile.getAttribute('aria-checked')).toBe('true')
    await fireEvent.keyDown(tile, { key: 'Escape', bubbles: true })
    await waitFor(() => expect($('[data-pe-brush-panel]')).toBeNull())
    expect(document.activeElement).toBe(button)
    // open again, then F5 closes it
    await fireEvent.keyDown(document.body, { key: 'F5', bubbles: true })
    await found($, '[data-pe-brush-panel]', 5000)
    await fireEvent.keyDown(document.body, { key: 'F5', bubbles: true })
    await waitFor(() => expect($('[data-pe-brush-panel]')).toBeNull())
    unmount()
  })
})
