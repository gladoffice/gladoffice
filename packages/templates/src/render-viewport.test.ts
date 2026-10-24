// SPDX-License-Identifier: MIT
// The browser tools (render, translations check, motion frames) size the viewport from the
// template; browsers take whole pixels only.
import { describe, expect, it } from 'vitest'
import { viewportOf } from '../tools/lib/browser.mjs'

describe('render viewport', () => {
  it("takes a page's own height, else the template's", () => {
    const t = { width: 1440, height: 900, pages: [{}, { height: 3200 }] }
    expect(viewportOf(t, 0)).toEqual({ width: 1440, height: 900 })
    expect(viewportOf(t, 1)).toEqual({ width: 1440, height: 3200 })
  })

  it('rounds a fractional size up to whole pixels (a delivered page 3679.57 px high)', () => {
    const t = { width: 1440, height: 900, pages: [{ height: 3679.57 }] }
    expect(viewportOf(t, 0)).toEqual({ width: 1440, height: 3680 })
  })
})
