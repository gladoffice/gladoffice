// SPDX-License-Identifier: Apache-2.0
// Stored data from older versions (docs/spec/shell.md): the one table of renamed kind ids.
import { expect, it } from 'vitest'
import { currentKind } from '../src/renamed-kinds'

it('the old ids picture and convert read as image and tools, and every other value as it is', () => {
  expect(currentKind('picture')).toBe('image')
  expect(currentKind('convert')).toBe('tools')
  for (const value of ['image', 'docs', 'audio', 'Picture', 'toString', '', undefined, null, 3])
    expect(currentKind(value)).toBe(value)
})
