// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The brush options UI (docs/spec/image-editor.md, Brush options UI): the field table and
// the ops, the Brush settings panel and its angle dial.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageOps, type Field } from '../src/agent/catalog'
import AngleDial from '../src/brush/AngleDial.svelte'
import { BRUSH_FIELDS } from '../src/brush/fields'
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
