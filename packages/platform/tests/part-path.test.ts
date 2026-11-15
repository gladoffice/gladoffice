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
    for (const outside of ['https://example.test/a.png', '//host/a.png', '../../../a.png', '%E0'])
      expect(partPath(slide, outside), outside).toBeNull()
  })
})
