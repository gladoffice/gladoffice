// SPDX-License-Identifier: Apache-2.0
// The strict envelopes' `info` block (docs/format/gladdoc.md and gladsheet.md, Info).
import { describe, expect, it } from 'vitest'
import { readInfoBlock } from '../src/index'

const fail = (message: string): never => {
  throw new Error(message)
}

describe('readInfoBlock', () => {
  it('reads the common metadata, and nothing when there is no block', () => {
    expect(readInfoBlock(undefined, false, fail)).toBeUndefined()
    const info = {
      title: 'T',
      authors: [{ name: 'Jane', role: 'editor' }],
      license: 'MIT OR Apache-2.0',
      language: ['fr', 'en'],
    }
    expect(readInfoBlock(info, false, fail)).toEqual(info)
  })

  it('refuses a malformed value and an unknown key with its path', () => {
    expect(() => readInfoBlock('x', false, fail)).toThrow('info is not an object')
    expect(() => readInfoBlock({ colour: 'red' }, false, fail)).toThrow(
      'unknown field "info.colour"',
    )
    expect(() => readInfoBlock({ authors: [{ name: 'A', role: '?' }] }, false, fail)).toThrow(
      'info.authors[0].role is not valid',
    )
    expect(() => readInfoBlock({ language: 'en' }, true, fail)).toThrow(
      'info.language is not valid',
    )
  })

  it('ignores an unknown key in a file of a newer minor', () => {
    expect(readInfoBlock({ title: 'T', colour: 'red' }, true, fail)).toEqual({ title: 'T' })
  })

  it('ignores an unknown key of an author in a newer minor, never a malformed known one', () => {
    const future = { authors: [{ name: 'Jane', future: 1 }] }
    expect(readInfoBlock(future, true, fail)).toEqual({ authors: [{ name: 'Jane' }] })
    expect(() => readInfoBlock(future, false, fail)).toThrow('info.authors[0].future is not valid')
    expect(() =>
      readInfoBlock({ authors: [{ name: 'Jane', future: 1, role: '?' }] }, true, fail),
    ).toThrow('info.authors[0].role is not valid')
  })
})
