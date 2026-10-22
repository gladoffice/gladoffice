// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The slide rail's width (docs/spec/editors.md, Slides layout).
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  RAIL_DEFAULT,
  RAIL_MAX,
  RAIL_MIN,
  clampRailWidth,
  readRailWidth,
  writeRailWidth,
} from './railWidth'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('slide rail width', () => {
  it('the rail width is clamped and remembered per kind', () => {
    expect(clampRailWidth(10)).toBe(RAIL_MIN)
    expect(clampRailWidth(9999)).toBe(RAIL_MAX)
    expect(clampRailWidth(250.6)).toBe(251)
    expect(clampRailWidth(Number.NaN)).toBe(RAIL_DEFAULT)

    expect(readRailWidth('deck')).toBe(RAIL_DEFAULT)
    writeRailWidth('deck', 300)
    writeRailWidth('site', 1000)
    expect(readRailWidth('deck')).toBe(300)
    expect(readRailWidth('site')).toBe(RAIL_MAX)
    expect(readRailWidth('design')).toBe(RAIL_DEFAULT)
    // a stored value that is out of bounds or not a number
    localStorage.setItem('artboard:rail-width:deck', '50')
    expect(readRailWidth('deck')).toBe(RAIL_MIN)
    localStorage.setItem('artboard:rail-width:deck', 'wide')
    expect(readRailWidth('deck')).toBe(RAIL_DEFAULT)
  })

  it('blocked storage falls back to the default and never throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(() => writeRailWidth('deck', 300)).not.toThrow()
    expect(readRailWidth('deck')).toBe(RAIL_DEFAULT)
  })
})
