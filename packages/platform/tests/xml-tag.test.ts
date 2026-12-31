// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  xsdBoolean,
  xsdUnsignedInt,
  attributeValue,
  readXmlTags,
  rewriteStartTag,
  xmlTags,
  XmlUnreadable,
} from '../src/xml-tag'

const MAIN = 'urn:main'

describe('readXmlTags', () => {
  it('reads attributes in either quote style and decodes their references', () => {
    const tags = readXmlTags(`<c r='A1' t="arr&#97;y" s = "1&amp;2"/>`)!
    expect(tags).toHaveLength(1)
    const [c] = tags
    expect(c?.kind).toBe('start')
    expect(c?.selfClosing).toBe(true)
    expect(attributeValue(c!, 'r')).toBe('A1')
    expect(attributeValue(c!, 't')).toBe('array')
    expect(attributeValue(c!, 's')).toBe('1&2')
  })

  it('skips comments, CDATA, processing instructions and the doctype', () => {
    const tags = readXmlTags(
      `<?xml version="1.0"?><!DOCTYPE x><w><!-- <calcPr/> --><![CDATA[<calcPr/>]]><calcPr a="1"/></w>`,
    )!
    expect(tags.filter((tag) => tag.local === 'calcPr')).toHaveLength(1)
  })

  it('resolves each element namespace through the bindings in scope', () => {
    const tags = readXmlTags(
      `<x:w xmlns:x='${MAIN}'><x:a/><x:b xmlns:x="urn:other"><x:c/></x:b><x:d/></x:w>`,
    )!
    const starts = tags.filter((tag) => tag.kind === 'start')
    expect(starts.map((tag) => [tag.local, tag.namespace])).toEqual([
      ['w', MAIN],
      ['a', MAIN],
      ['b', 'urn:other'],
      ['c', 'urn:other'],
      ['d', MAIN],
    ])
  })

  it('answers null for markup it cannot read', () => {
    expect(readXmlTags('<a b="1></a>')).toBeNull()
    expect(readXmlTags('<a><!-- open </a>')).toBeNull()
    expect(readXmlTags('<a></b>')).toBeNull()
    expect(readXmlTags('<a b="1" b="2"/>')).toBeNull()
  })

  it('reads a reference XML does not define, or a character it forbids, as unreadable', () => {
    expect(readXmlTags('<a b="&constructor;"/>')).toBeNull()
    expect(readXmlTags('<a b="&#0;"/>')).toBeNull()
    expect(readXmlTags('<a b="&#xFFFE;"/>')).toBeNull()
    expect(readXmlTags('<a b="&#9;&#x1F600;"/>')?.[0]?.attributes[0]?.value).toBe('\t\u{1F600}')
  })

  it('reads tags one at a time, and throws where the whole read answers null', () => {
    const tags = xmlTags('<a><b/></a>')
    expect(tags.next().value).toMatchObject({ name: 'a', depth: 0 })
    expect(tags.next().value).toMatchObject({ name: 'b', depth: 1, selfClosing: true })
    expect(() => [...xmlTags('<a><b></a>')]).toThrow(XmlUnreadable)
  })
})

describe('rewriteStartTag', () => {
  it('replaces, removes and adds attributes and keeps the others as written', () => {
    const xml = `<w><c r='A1' t='str' s="2"><v>x</v></c></w>`
    const c = readXmlTags(xml)!.find((tag) => tag.local === 'c')!
    expect(rewriteStartTag(xml, c, { t: null })).toBe(`<w><c r='A1' s="2"><v>x</v></c></w>`)
    expect(rewriteStartTag(xml, c, { t: 'e', cm: '1' })).toBe(
      `<w><c r='A1' t="e" s="2" cm="1"><v>x</v></c></w>`,
    )
    expect(rewriteStartTag(xml, c, { s: 'a"<&' })).toBe(
      `<w><c r='A1' t='str' s="a&quot;&lt;&amp;"><v>x</v></c></w>`,
    )
  })

  it('keeps a self-closing tag self-closing', () => {
    const xml = `<calcPr calcId="1" fullCalcOnLoad='0' />`
    const tag = readXmlTags(xml)![0]!
    expect(rewriteStartTag(xml, tag, { fullCalcOnLoad: '1' })).toBe(
      `<calcPr calcId="1" fullCalcOnLoad="1" />`,
    )
  })
})

// XML Schema's own lexical spaces (Codex review 15): whitespace collapsed, no stricter and
// no looser than xsd:boolean and xsd:unsignedInt
describe('xsd values', () => {
  it('reads xsd:boolean', () => {
    expect([' true ', '1', '\n0\t', 'false'].map(xsdBoolean)).toEqual([true, true, false, false])
    expect(['TRUE', 'yes', '', '01', '\u00a0true'].map(xsdBoolean)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ])
  })

  it('reads xsd:unsignedInt', () => {
    expect([' +0 ', '01', '4294967295', '7'].map(xsdUnsignedInt)).toEqual([0, 1, 4294967295, 7])
    expect(['-1', '1.0', '', '4294967296', '0x1', '+', '\u00a01'].map(xsdUnsignedInt)).toEqual(
      Array(7).fill(undefined),
    )
  })
})

it('reads awkward markup with the same names, bindings, values and offsets', () => {
  for (const [xml, expected] of [
    [
      `<a b='x' c="&amp;&#65;"/>`,
      [
        [
          'start',
          'a',
          undefined,
          0,
          25,
          [
            ['b', 'x'],
            ['c', '&A'],
          ],
        ],
      ],
    ],
    ['<a\u00a0b\u2003=\ufeff"c"\u2028/>', [['start', 'a', undefined, 0, 13, [['b', 'c']]]]],
    ['<a\vb\f="c"/>', [['start', 'a', undefined, 0, 11, [['b', 'c']]]]],
    [
      '<x:a xmlns:x="u"><x:b/></x:a>',
      [
        ['start', 'x:a', 'u', 0, 17, [['xmlns:x', 'u']]],
        ['start', 'x:b', 'u', 17, 23, []],
        ['end', 'x:a', 'u', 23, 29, []],
      ],
    ],
    [
      '<?p?><!DOCTYPE a [<!ELEMENT a EMPTY>]><!--x--><![CDATA[<b/>]]><a/>',
      [['start', 'a', undefined, 62, 66, []]],
    ],
    ['<a b="&bad;"/>', null],
    ['<a b="x/>', null],
    ['<a>', null],
    ['<!--', null],
    ['<![CDATA[', null],
    ['<?p', null],
    ['<!DOCTYPE a [>', null],
  ] as const) {
    const tags = readXmlTags(xml)
    expect(
      tags &&
        tags.map((t) => [
          t.kind,
          t.name,
          t.namespace,
          t.start,
          t.end,
          t.attributes.map((a) => [a.name, a.value]),
        ]),
      xml,
    ).toEqual(expected)
  }
})
