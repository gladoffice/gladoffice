// SPDX-License-Identifier: Apache-2.0
// Univer's CJK character classes are computed at build time (editors.md, First open).
import * as cjk from 'cjk-regex'
import { describe, expect, it } from 'vitest'
import { cjkRegexModule } from '../config/cjk-regex'

describe('precomputed CJK character classes match cjk-regex', () => {
  it('builds the same regular expressions for every flag set', async () => {
    const source = await cjkRegexModule()
    const url = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
    const precomputed = (await import(/* @vite-ignore */ url)) as typeof cjk
    expect(source.length).toBeLessThan(16 * 1024)
    for (const name of ['all', 'letters', 'punctuations'] as const)
      for (const flags of [undefined, '', 'g', 'u', 'gu', 'iu']) {
        const expected = cjk[name]().toRegExp(flags)
        const actual = precomputed[name]().toRegExp(flags)
        expect(actual.source, `${name} ${flags}`).toBe(expected.source)
        expect(actual.flags, `${name} ${flags}`).toBe(expected.flags)
      }
  })
})
