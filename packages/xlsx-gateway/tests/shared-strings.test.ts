// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { parseSharedStringsXml } from '../src/gateway/xlsx-gateway'

it('an empty shared string keeps its number and a reading is no part of a text', () => {
  const items = [
    '<si/>',
    '<si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh><phoneticPr fontId="1"/></si>',
    '<si><r><t xml:space="preserve"/></r><r><rPr><b/></rPr><t>a &amp; b</t></r></si>',
    '<si><t/></si>',
    '<si><t>last</t></si>',
  ]
  expect(parseSharedStringsXml(`<sst>${items.join('')}</sst>`)).toEqual([
    '',
    '東京',
    'a & b',
    '',
    'last',
  ])
})
