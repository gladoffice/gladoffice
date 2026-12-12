// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { BlockBox } from '@gladoffice/docs-core/pagination'
import { tocEntryTops } from '../src/renderer/pagination-print-gaps'

function el(html: string): HTMLElement {
  const host = document.createElement('div')
  host.innerHTML = html
  return host.firstElementChild as HTMLElement
}

/** the TOC lines of a body, each in its own paragraph as the editor renders them */
function tocLines(body: string): HTMLElement[] {
  const host = document.createElement('div')
  host.innerHTML = body
  return [...host.querySelectorAll<HTMLElement>('.doc-toc-line')]
}

const line = (title: string, anchor?: string) =>
  `<p><span class="doc-toc-line" data-toc-title="${title}"${anchor ? ` data-toc-anchor="${anchor}"` : ''}></span></p>`

describe('TOC entry pages', () => {
  it('an entry without an anchor takes the page of the heading with its text', () => {
    const lines = tocLines(
      line('Intro') + line('Costs') + line('Costs') + line('Missing') + line('Linked', '_Toc1'),
    )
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

  it('an anchored entry moves the heading match past its heading', () => {
    const lines = tocLines(line('Costs', '_Toc1') + line('Costs'))
    const blocks = [
      { top: 900, height: 20, el: el('<h2>Costs</h2>'), docxIndex: 3 },
      { top: 1900, height: 20, el: el('<h2>Costs</h2>'), docxIndex: 8 },
    ] as BlockBox[]
    const parsed = [{ type: 'heading', docxIndex: 3, hiddenBookmarks: ['_Toc1'], runs: [] }]
    expect(tocEntryTops(lines, parsed as never, blocks)).toEqual([900, 1900])
  })

  it('each table of contents matches headings from the start', () => {
    const lines = tocLines(line('Intro') + line('Costs') + '<p>Figures</p>' + line('Intro'))
    const blocks = [
      { top: 10, height: 20, el: el('<h1>Intro</h1>') },
      { top: 900, height: 20, el: el('<h1>Costs</h1>') },
    ] as BlockBox[]
    expect(tocEntryTops(lines, [] as never, blocks)).toEqual([10, 900, 10])
  })
})
