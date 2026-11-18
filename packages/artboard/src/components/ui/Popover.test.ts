// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The toolbar's popovers (Popover.svelte): Escape closes them, and they stay inside the
// window, never over their own trigger (docs/spec/shell.md, UI consistency: Menus; UI sweep
// 2026-11-18: the page background's gradient picker ran off the bottom and covered its swatch).
import { fireEvent, render } from '@testing-library/svelte'
import { describe, expect, it } from 'vitest'
import ColorPickerPopover from '../pickers/ColorPickerPopover.svelte'
import { placePopover } from './popover-place'

const view = { width: 1280, height: 687 }
// the page background's swatch in the toolbar row
const swatch = { left: 90, right: 118, top: 49, bottom: 77 }

describe('a toolbar popover', () => {
  it('closes on Escape', async () => {
    render(ColorPickerPopover, { value: '#ffffff', onChange: () => {} })
    const trigger = document.querySelector<HTMLButtonElement>('button.swatch')!
    await fireEvent.click(trigger)
    expect(document.querySelector('.artboard-pop')).not.toBeNull()
    await fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(document.querySelector('.artboard-pop')).toBeNull()
  })

  it('opens below its trigger when it fits', () => {
    expect(placePopover(swatch, { width: 252, height: 400 }, view)).toEqual({
      left: 90,
      top: 85,
    })
  })

  it('opens above its trigger when only that side has room', () => {
    const low = { left: 90, right: 118, top: 600, bottom: 628 }
    expect(placePopover(low, { width: 252, height: 400 }, view)).toEqual({ left: 90, top: 192 })
  })

  it('a popover taller than either side stays in the window, off its trigger, and scrolls', () => {
    const place = placePopover(swatch, { width: 252, height: 900 }, view)
    expect(place).toEqual({ left: 90, top: 85, maxHeight: 687 - 8 - 85 })
    // never over its trigger, so a second click on the trigger still closes it
    expect(place.top).toBeGreaterThanOrEqual(swatch.bottom)
  })

  it('takes the roomier side above when it does not fit either side', () => {
    const low = { left: 90, right: 118, top: 500, bottom: 528 }
    expect(placePopover(low, { width: 252, height: 900 }, view)).toEqual({
      left: 90,
      top: 8,
      maxHeight: 500 - 8 - 8,
    })
  })

  it('is kept inside the window from side to side', () => {
    const right = { left: 1200, right: 1228, top: 49, bottom: 77 }
    expect(placePopover(right, { width: 252, height: 100 }, view).left).toBe(1280 - 252 - 8)
    expect(placePopover(right, { width: 252, height: 100 }, view, 'end').left).toBe(1228 - 252)
    expect(placePopover(swatch, { width: 252, height: 100 }, view, 'center').left).toBe(8)
  })
})
