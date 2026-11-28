// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { parseXml } from '../src/xps/xml'

it('reads case-sensitive XPS elements and local attributes, recovering at an ancestor end tag', () => {
  const xml = `<x:Page xml:Lang="en" x:Lang='fr'>   <Glyph>&amp; &AMP; &nbsp; &#65;</unknown><![CDATA[<&]]></Page><Next/>`
  expect(parseXml(xml).children).toEqual([
    {
      name: 'Page',
      attrs: { Lang: 'fr' },
      children: [{ name: 'Glyph', attrs: {}, children: ['& &AMP; &nbsp; A', '<&'] }],
    },
    { name: 'Next', attrs: {}, children: [] },
  ])
})
