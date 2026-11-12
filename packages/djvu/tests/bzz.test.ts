// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { BzzError, decodeBzz } from '../src/bzz'
import { fixture } from './helpers'
import { fixtureText } from './text'

describe('BZZ', () => {
  it('BZZ gives back the text it packed', () => {
    expect(new TextDecoder().decode(decodeBzz(fixture('text.bzz')))).toBe(fixtureText())
  })

  it('a damaged stream throws instead of returning garbage', () => {
    const bytes = fixture('text.bzz').slice()
    for (let i = 40; i < 80; i++) bytes[i] = bytes[i]! ^ 0x5a
    expect(() => decodeBzz(bytes)).toThrow(BzzError)
  })
})
