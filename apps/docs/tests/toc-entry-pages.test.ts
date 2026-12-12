// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { BlockBox } from '@gladoffice/docs-core/pagination'
import { tocEntryTops } from '../src/renderer/pagination-print-gaps'

function el(html: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  return host.firstElementChild as HTMLElement
}

describe('TOC entry pages', () => {
  it('an entry without an anchor takes the page of the heading with its text', () => {
    const lines = [
      el('<div class="doc-toc-line" data-toc-title="Intro"></div>'),
      el('<div class="doc-toc-line" data-toc-title="Costs"></div>'),
      el('<div class="doc-toc-line" data-toc-title="Costs"></div>'),
      el('<div class="doc-toc-line" data-toc-title="Missing"></div>'),
      el('<div class="doc-toc-line" data-toc-anchor="_Toc1" data-toc-title="Linked"></div>'),
    ]
    const blocks = [
      { top: 10, height: 20, el: el('<h1>Intro</h1>') },
      { top: 50, height: 20, el: el('<p>Costs</p>') },
      { top: 900, height: 20, el: el('<h2>Costs</h2>') },
      { top: 1900, height: 20, el: el('<h2> Costs </h2>') },
      { top: 2500, height: 20, el: el('<h1>Linked</h1>'), docxIndex: 7 },
    ] as BlockBox[]
    const parsed = [{ type: 'heading', docxIndex: 7, hiddenBookmarks: ['_Toc1'], runs: [] }]
    expect(tocEntryTops(lines, parsed as never, blocks)).toEqual([10, 900, 1900, undefined, 2500])
  })
})
