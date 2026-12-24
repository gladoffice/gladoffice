// SPDX-License-Identifier: Apache-2.0
// Sort's order of texts (docs/spec/editors/spreadsheet.md, Region formats)
import { describe, expect, it } from 'vitest'
import { computeSortedRowOrder } from '../src/domain/sort-range'
import { setSortLocale } from '../src/glad/text-order'

describe('text order', () => {
  const sorted = (names: string[], locale: string) => {
    setSortLocale(locale)
    const order = computeSortedRowOrder(
      names.map((name) => [name]),
      0,
      true,
    )
    setSortLocale('en')
    return order.map((i) => names[i]).join(' ')
  }

  it("follows the Region's language", () => {
    expect(sorted(['张伟', '李娜', '王芳', '陈静', '安琪'], 'zh-CN')).toBe(
      '安琪 陈静 李娜 王芳 张伟',
    )
    expect(sorted(['Zebra', 'Öberg', 'Ångström', 'Adam'], 'sv-SE')).toBe(
      'Adam Zebra Ångström Öberg',
    )
    expect(sorted(['Chalupa', 'Horse', 'Cibule'], 'cs-CZ')).toBe('Cibule Horse Chalupa')
  })
})
