// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { packPages } from '../src/convert/pdf'

describe('pdf pages', () => {
  it('chapters start a page and blocks are not split unless taller than a page', () => {
    const pages = packPages(
      [
        { height: 300, chapterStart: true },
        { height: 300, chapterStart: false },
        { height: 300, chapterStart: false },
        { height: 50, chapterStart: true },
        { height: 1500, chapterStart: false },
      ],
      700,
    )
    expect(pages).toEqual([
      [
        { block: 0, offset: 0 },
        { block: 1, offset: 0 },
      ],
      [{ block: 2, offset: 0 }],
      [{ block: 3, offset: 0 }],
      [{ block: 4, offset: 0 }],
      [{ block: 4, offset: 700 }],
      [{ block: 4, offset: 1400 }],
    ])
  })
})
