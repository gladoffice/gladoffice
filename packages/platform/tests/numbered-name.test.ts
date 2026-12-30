// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { numberedName } from '../src/numbered-name'

it('a part of an export is named by its place and its text, safe on every file system', () => {
  expect(numberedName(0, 3, 'Piano', 'Track')).toBe('01 Piano')
  // two parts of one name stay two files
  expect(numberedName(1, 3, 'Piano', 'Track')).toBe('02 Piano')
  expect(numberedName(0, 1, ' B/G: "vox"?\n<2> ', 'Track')).toBe('01 B G vox 2')
  expect(numberedName(1, 2, '///', 'Track')).toBe('02 Track')
  expect(numberedName(6, 120, 'CON', 'Track')).toBe('007 CON')
  // a cut never splits a character
  expect(numberedName(0, 1, '🎻'.repeat(100), 'Track')).toBe(`01 ${'🎻'.repeat(80)}`)
})
