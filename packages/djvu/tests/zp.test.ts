// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { decodeBzz } from '../src/bzz'
import { ZpDecoder } from '../src/zp'
import { fixture } from './helpers'
import { fixtureText } from './text'

describe('ZP coder', () => {
  it('the ZP coder decodes what the reference encoder wrote', () => {
    // text.bzz was written by DjVuLibre's bzz: its first numbers are pass-through coded.
    const zp = new ZpDecoder(fixture('text.bzz'))
    let size = 1
    while (size < 1 << 24) size = (size << 1) | zp.passThroughHalf()
    expect(size - (1 << 24)).toBe(10240)
    // The rest is adaptive (context) decisions; every byte coming back right exercises them.
    expect(new TextDecoder().decode(decodeBzz(fixture('text.bzz')))).toBe(fixtureText())
  })

  it('reads ones past the end of its data', () => {
    const zp = new ZpDecoder(new Uint8Array(0))
    for (let i = 0; i < 64; i++) expect(zp.passThrough()).toBe(0)
  })
})
