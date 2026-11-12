// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'

import { shapeTextKeyAction } from '../src/renderer/WorkbookVisuals'

const key = (key: string, extra: Partial<Parameters<typeof shapeTextKeyAction>[0]> = {}) =>
  shapeTextKeyAction({ key, shiftKey: false, isComposing: false, keyCode: 0, ...extra })

describe('shape text editing keys', () => {
  it('Enter commits a shape text, Shift+Enter is a new line, Escape cancels', () => {
    expect(key('Enter')).toBe('commit')
    expect(key('Enter', { shiftKey: true })).toBeNull()
    expect(key('Escape')).toBe('cancel')
    expect(key('a')).toBeNull()
  })

  it('Enter during IME composition picks the candidate and does not commit the shape text', () => {
    expect(key('Enter', { isComposing: true })).toBeNull()
    // Safari and older Chromium report the composing Enter as keyCode 229
    expect(key('Enter', { keyCode: 229 })).toBeNull()
    expect(key('Escape', { isComposing: true })).toBeNull()
  })
})
