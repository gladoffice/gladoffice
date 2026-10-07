// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { needsFreshSaveGesture } from '../src/save-intent'

describe('native save activation', () => {
  it('requests a real continuation click when slow serialization exhausts activation', () => {
    expect(needsFreshSaveGesture(true, { isActive: false })).toBe(true)
  })
  it('does not interrupt an active gesture or the download fallback', () => {
    expect(needsFreshSaveGesture(true, { isActive: true })).toBe(false)
    expect(needsFreshSaveGesture(false, { isActive: false })).toBe(false)
    expect(needsFreshSaveGesture(true, undefined)).toBe(false)
  })
})
