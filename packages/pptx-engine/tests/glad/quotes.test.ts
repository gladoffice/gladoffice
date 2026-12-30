// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { plainAttributes } from '../../src/glad/quotes'

describe('attributes in one spelling', () => {
  it('a part already in that spelling comes back as the same text', () => {
    const xml = '<?xml version="1.0"?><p:sld a="1" b=""><a:t>it\'s</a:t></p:sld>'
    expect(plainAttributes(xml)).toBe(xml)
  })

  it('single quotes and spaces around the sign become the plain form', () => {
    expect(plainAttributes(`<p:ph type='body' idx = "1"\n sz= 'half'/>`)).toBe(
      `<p:ph type="body" idx="1"\n sz="half"/>`,
    )
  })

  it('a double quote inside a single-quoted value is escaped', () => {
    expect(plainAttributes(`<a:latin typeface='A "B"'/>`)).toBe(
      '<a:latin typeface="A &quot;B&quot;"/>',
    )
  })

  it('a value that looks like an attribute, or holds a tag end, is kept', () => {
    expect(plainAttributes(`<p:cNvPr id='2' descr="x = 'y' > z"/>`)).toBe(
      `<p:cNvPr id="2" descr="x = 'y' > z"/>`,
    )
  })

  it('text, comments and CDATA are left alone', () => {
    const inner = `<a:t>if a = 'b'</a:t><!-- <x y='1'> --><![CDATA[<x y='1'>]]>`
    expect(plainAttributes(`<a:p r='1'>${inner}</a:p>`)).toBe(`<a:p r="1">${inner}</a:p>`)
  })

  it.each([`<a b='c'/><a d="`, '<!--', '<![CDATA[', '<a '])(
    'a damaged part of %s ends quickly',
    (bad) => {
      const start = performance.now()
      plainAttributes(`<a b='c'/>${bad.repeat(50_000)}`)
      expect(performance.now() - start).toBeLessThan(2000)
    },
  )
})
