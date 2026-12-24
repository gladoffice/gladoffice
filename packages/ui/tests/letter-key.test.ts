// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The letter a shortcut means (docs/spec/quality.md, Shortcut letters).
import { expect, it } from 'vitest'
import { letterKey } from '../src/letter-key'

const letter = (key: string, code: string, init: KeyboardEventInit = {}) =>
  letterKey(new KeyboardEvent('keydown', { key, code, ctrlKey: true, ...init }))

it('a shortcut letter is the one the layout types, on AZERTY and Dvorak too', () => {
  expect(letter('a', 'KeyQ')).toBe('a')
  expect(letter('S', 'KeyS', { shiftKey: true })).toBe('s')
  expect(letter('o', 'KeyS')).toBe('o')
  // punctuation and accents that sit on a letter's place are not that letter
  expect(letter(',', 'KeyM')).toBe(',')
  expect(letter(';', 'KeyZ')).toBe(';')
  expect(letter("'", 'KeyQ')).toBe("'")
  expect(letter('é', 'KeyW')).toBe('é')
  // Turkish: the dotless i's key is the I of a shortcut
  expect(letter('\u0131', 'KeyI')).toBe('i')
})

it('a layout without Latin letters, and Option on macOS, give the letter by its place', () => {
  expect(letter('ы', 'KeyS')).toBe('s')
  expect(letter('σ', 'KeyS')).toBe('s')
  expect(letter('س', 'KeyS')).toBe('s')
  // one Arabic key types two characters; with Shift others type brackets
  expect(letter('لا', 'KeyB')).toBe('b')
  expect(letter('}', 'KeyC', { shiftKey: true })).toBe('c')
  expect(letter('ד', 'KeyS')).toBe('s')
  expect(letter('å', 'KeyA', { altKey: true })).toBe('a')
  expect(letter('Dead', 'KeyE', { altKey: true })).toBe('e')
})

it('a key an input method converts with is no letter', () => {
  // Windows sends the name Process with the place of the key; Safari only the key code
  expect(letter('Process', 'KeyO')).toBe('process')
  expect(letter('s', 'KeyS', { isComposing: true })).toBe('process')
  expect(letter('s', 'KeyS', { keyCode: 229 })).toBe('process')
})

it('other keys keep their name in lower case', () => {
  expect(letter('ArrowLeft', 'ArrowLeft')).toBe('arrowleft')
  expect(letter('&', 'Digit1')).toBe('&')
  expect(letter('ж', 'Semicolon')).toBe('ж')
  expect(letterKey(new KeyboardEvent('keydown', { key: 'x' }))).toBe('x')
})
