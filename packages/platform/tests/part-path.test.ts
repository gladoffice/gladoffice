// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { partPath } from '../src/part-path'

describe('relationship targets', () => {
  it('a relationship target resolves against its part and never leaves the package', () => {
    const slide = 'ppt/slides/slide1.xml'
    expect(partPath(slide, '../media/image%201.png')).toBe('ppt/media/image 1.png')
    expect(partPath(slide, './chart.xml')).toBe('ppt/slides/chart.xml')
    expect(partPath(slide, '/ppt/comments/comment1.xml')).toBe('ppt/comments/comment1.xml')
    expect(partPath(slide, '..\\media\\image1.png')).toBe('ppt/media/image1.png')
    for (const outside of ['https://example.test/a.png', '//host/a.png', '%E0'])
      expect(partPath(slide, outside), outside).toBeNull()
  })

  it('a step above the root is dropped, as RFC 3986 reads it, so no path leaves the package', () => {
    // LibreOffice's _rels/.rels of a workbook or presentation with custom XML
    expect(partPath('', '../customXml/item1.xml')).toBe('customXml/item1.xml')
    expect(partPath('', '../..')).toBeNull()
    for (const target of [
      '../../../../etc/passwd',
      '/../../etc/passwd',
      '..\\..\\..\\..\\etc\\passwd',
      '\\..\\etc\\passwd',
      '%2e%2e/%2E%2E/..%2f..%5C../etc/passwd',
      './/..//../..//etc/./passwd',
    ])
      expect(partPath('ppt/slides/slide1.xml', target), target).toBe('etc/passwd')
  })
})
