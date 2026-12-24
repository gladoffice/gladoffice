// SPDX-License-Identifier: Apache-2.0
// Attribute lookup on an element's open tag (src/xml.ts): an attribute is found only as an
// attribute, never inside another attribute's quoted value.
import { describe, expect, it } from 'vitest'
import { attr, parse, removeAttr, serialize, setAttr } from '../src/xml'

const root = (xml: string) => parse(xml)!.root

describe('xml attributes', () => {
  it('an attribute name inside another quoted value is not the attribute', () => {
    const el = root(`<p:showPr p:note='say loop="1" here' showNarration="1"/>`)
    expect(attr(el, 'loop')).toBeUndefined()
    setAttr(el, 'loop', '1')
    expect(serialize(el)).toBe(`<p:showPr p:note='say loop="1" here' showNarration="1" loop="1"/>`)
    removeAttr(el, 'loop')
    expect(serialize(el)).toBe(`<p:showPr p:note='say loop="1" here' showNarration="1"/>`)
    const real = root(`<p:showPr p:note="a loop='0' b" loop='1'/>`)
    expect(attr(real, 'loop')).toBe('1')
    setAttr(real, 'loop', '0')
    expect(serialize(real)).toBe(`<p:showPr p:note="a loop='0' b" loop="0"/>`)
  })
})
