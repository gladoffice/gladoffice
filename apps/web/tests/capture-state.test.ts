// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { shouldDeferBackgroundCapture } from '../src/capture-state'

describe('non-disruptive local recovery', () => {
  it('never forces a spreadsheet cell edit to commit in the background', () => {
    expect(
      shouldDeferBackgroundCapture('sheets', {
        pointerActive: false,
        focused: true,
        editableActive: true,
      }),
    ).toBe(true)
  })
  it('Slides waits only for a pointer gesture, not for a focused text box', () => {
    for (const kind of ['slides', 'design'] as const)
      expect(
        shouldDeferBackgroundCapture(kind, {
          pointerActive: false,
          focused: true,
          editableActive: true,
          editing: true,
        }),
      ).toBe(false)
    expect(
      shouldDeferBackgroundCapture('slides', {
        pointerActive: true,
        focused: true,
        editableActive: false,
      }),
    ).toBe(true)
  })
  it('uses real edit state when a grid retains focus after committing a cell', () => {
    expect(
      shouldDeferBackgroundCapture('sheets', {
        pointerActive: false,
        focused: true,
        editableActive: true,
        editing: false,
      }),
    ).toBe(false)
  })
  it('allows hidden/blurred tabs to save and waits for active pointer gestures', () => {
    expect(
      shouldDeferBackgroundCapture('slides', {
        pointerActive: false,
        focused: false,
        editableActive: true,
      }),
    ).toBe(false)
    expect(
      shouldDeferBackgroundCapture('slides', {
        pointerActive: true,
        focused: true,
        editableActive: false,
      }),
    ).toBe(true)
  })
  it('waits while a focused Docs header, footer or text box is edited in place', () => {
    const state = { pointerActive: false, focused: true, editableActive: true }
    expect(shouldDeferBackgroundCapture('docs', { ...state, editing: true })).toBe(true)
    expect(shouldDeferBackgroundCapture('docs', { ...state, editing: false })).toBe(false)
    expect(shouldDeferBackgroundCapture('docs', { ...state, focused: false, editing: true })).toBe(
      false,
    )
  })
  it('does not prevent safe text-editor recovery while the editor has focus', () => {
    expect(
      shouldDeferBackgroundCapture('docs', {
        pointerActive: false,
        focused: true,
        editableActive: true,
      }),
    ).toBe(false)
    expect(
      shouldDeferBackgroundCapture('code', {
        pointerActive: false,
        focused: true,
        editableActive: true,
      }),
    ).toBe(false)
  })
})
