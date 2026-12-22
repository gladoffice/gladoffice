// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Keys of an input method (docs/spec/quality.md, Enter during IME composition).
import { expect, it } from 'vitest'
import { isComposing } from '../src/composing'

it('a key of an input method is one that composes, or Safari’s commit key with code 229', () => {
  const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { key: 'Enter', ...init })
  expect(isComposing(key({ isComposing: true }))).toBe(true)
  expect(isComposing(key({ keyCode: 229 }))).toBe(true)
  expect(isComposing(key({ keyCode: 13 }))).toBe(false)
  // an input event has no key code
  expect(isComposing(new InputEvent('input', { isComposing: true }))).toBe(true)
  expect(isComposing(new InputEvent('input'))).toBe(false)
})
