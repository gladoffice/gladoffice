// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 4
import { beforeEach, describe, expect, it } from 'vitest'
import { gladEntries, readGladEntries } from '../export/glad-codec'
import type { CodeElement } from '../types'
import { createDocument } from '../utils/factory'
import { codeSrc, createCode } from './model'
import {
  codeDigest,
  isTrusted,
  trust,
  trustScript,
  TRUST_KEY,
  TRUST_MAX,
  untrustedCode,
} from './trust.svelte'

beforeEach(() => localStorage.clear())

const hex = (n: number) => n.toString(16).padStart(64, '0')

describe('the trust record', () => {
  it('a script is trusted by its digest, not by its file', async () => {
    const mine = codeSrc('glad.render = () => {}')
    await trustScript(mine)
    const digest = await codeDigest(mine)
    expect(digest).toMatch(/^[0-9a-f]{64}$/)
    expect(isTrusted(digest)).toBe(true)
    // the same script in any other file, document or element is trusted too
    expect(isTrusted(await codeDigest(codeSrc('glad.render = () => {}')))).toBe(true)
    // one character more is another script
    expect(isTrusted(await codeDigest(codeSrc('glad.render = () => {} ')))).toBe(false)
    // nothing about it is in the document
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages[0]!.elements = [{ ...createCode({ width: 10, height: 10 }), src: mine }]
    expect(JSON.stringify(doc)).not.toContain(digest)
  })

  it('the record keeps the latest 1,000 digests', () => {
    trust(Array.from({ length: TRUST_MAX + 5 }, (_, i) => hex(i)))
    expect(isTrusted(hex(0))).toBe(false)
    expect(isTrusted(hex(5))).toBe(true)
    // trusting one again makes it the latest
    trust([hex(5)])
    trust([hex(9999)])
    expect(isTrusted(hex(5))).toBe(true)
    expect(isTrusted(hex(6))).toBe(false)
    const stored = JSON.parse(localStorage.getItem(TRUST_KEY)!) as { v: number; digests: string[] }
    expect(stored.v).toBe(1)
    expect(stored.digests).toHaveLength(TRUST_MAX)
    expect(stored.digests.at(-1)).toBe(hex(9999))
  })

  it('a damaged record trusts nothing and is replaced on the next trust', () => {
    for (const damaged of [
      '{',
      '{"v":2,"digests":[]}',
      `{"v":1,"digests":["${'g'.repeat(64)}"]}`,
    ]) {
      localStorage.setItem(TRUST_KEY, damaged)
      expect(isTrusted('g'.repeat(64))).toBe(false)
    }
    trust([hex(1)])
    expect(JSON.parse(localStorage.getItem(TRUST_KEY)!)).toEqual({ v: 1, digests: [hex(1)] })
  })

  it('untrustedCode lists the scripts this device has not trusted', async () => {
    const doc = createDocument({ width: 100, height: 100 })
    const mine: CodeElement = { ...createCode({ width: 10, height: 10 }), id: 'mine' }
    const theirs: CodeElement = { ...mine, id: 'theirs', src: codeSrc('glad.render = () => 1') }
    doc.pages[0]!.elements = [
      mine,
      {
        id: 'g',
        type: 'group',
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        rotation: 0,
        opacity: 1,
        children: [theirs],
      },
    ]
    await trustScript(mine.src)
    expect(await untrustedCode(doc)).toEqual([
      { page: doc.pages[0]!.id, id: 'theirs', digest: await codeDigest(theirs.src) },
    ])
  })

  it('opening a file trusts none of its code', async () => {
    const doc = createDocument({ width: 100, height: 100 })
    doc.pages[0]!.elements = [{ ...createCode({ width: 10, height: 10 }), id: 'c' }]
    // a file from elsewhere: opening it trusts nothing
    const opened = await readGladEntries(await gladEntries(doc))
    expect(localStorage.getItem(TRUST_KEY)).toBeNull()
    expect(await untrustedCode(opened)).toHaveLength(1)
  })
})
