// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { BlockBox } from '@gladoffice/docs-core/pagination'
import { tocEntryTops } from '../src/renderer/pagination-print-gaps'

/** a body as the editor renders it: each TOC entry in its own paragraph, page gaps between
 *  blocks; a block's data-top is its layout top and data-idx its docxIndex */
function doc(body: string): { lines: HTMLElement[]; blocks: BlockBox[] } {
  const host = document.createElement('div')
  host.innerHTML = body
  const blocks = [...host.children]
    .filter((el) => !el.classList.contains('page-gap'))
    .map((el) => {
      const { top, idx } = (el as HTMLElement).dataset
      return {
        top: Number(top ?? 0),
        height: 20,
        el,
        ...(idx ? { docxIndex: Number(idx) } : {}),
      } as BlockBox
    })
  return { lines: [...host.querySelectorAll<HTMLElement>('.doc-toc-line')], blocks }
}

const line = (title: string, opts: { anchor?: string; level?: number } = {}) =>
  `<p><span class="doc-toc-line${opts.level ? ` doc-toc-l${opts.level}` : ''}" data-toc-title="${title}"${opts.anchor ? ` data-toc-anchor="${opts.anchor}"` : ''}></span></p>`
const heading = (level: number, text: string, top: number, idx?: number) =>
  `<h${level} data-top="${top}"${idx === undefined ? '' : ` data-idx="${idx}"`}>${text}</h${level}>`
const gap = '<div class="page-gap"></div>'

describe('TOC entry pages', () => {
  it('an entry without an anchor takes the page of the heading with its text', () => {
    const { lines, blocks } = doc(
      line('Intro') +
        line('Costs') +
        line('Costs') +
        line('Missing') +
        line('Linked', { anchor: '_Toc1' }) +
        heading(1, 'Intro', 10) +
        '<p data-top="50">Costs</p>' +
        heading(2, 'Costs', 900) +
        heading(2, ' Costs ', 1900) +
        heading(1, 'Linked', 2500, 7),
    )
    const parsed = [{ type: 'heading', docxIndex: 7, hiddenBookmarks: ['_Toc1'], runs: [] }]
    expect(tocEntryTops(lines, parsed as never, blocks)).toEqual([10, 900, 1900, undefined, 2500])
  })

  it('a numbered heading, drawn as a list item, is a heading of its level', () => {
    const { lines, blocks } = doc(
      line('Costs', { level: 2 }) +
        '<div class="doc-li" data-marker="1" role="heading" aria-level="1" data-top="900">Costs</div>' +
        '<div class="doc-li" data-marker="1." data-top="1200">Costs</div>' +
        '<div class="doc-li" data-marker="1.1" role="heading" aria-level="2" data-top="1900">Costs</div>',
    )
    expect(tocEntryTops(lines, [] as never, blocks)).toEqual([1900])
  })

  it('an anchored entry moves the heading match past its heading', () => {
    const { lines, blocks } = doc(
      line('Costs', { anchor: '_Toc1' }) +
        line('Costs') +
        heading(2, 'Costs', 900, 3) +
        heading(2, 'Costs', 1900, 8),
    )
    const parsed = [{ type: 'heading', docxIndex: 3, hiddenBookmarks: ['_Toc1'], runs: [] }]
    expect(tocEntryTops(lines, parsed as never, blocks)).toEqual([900, 1900])
  })

  it('an unresolved anchor still uses up the heading of its title', () => {
    const { lines, blocks } = doc(
      line('Costs', { anchor: '_TocGone' }) +
        line('Costs') +
        heading(2, 'Costs', 900) +
        heading(2, 'Costs', 1900),
    )
    expect(tocEntryTops(lines, [] as never, blocks)).toEqual([undefined, 1900])
  })

  it('each table of contents matches headings from the start', () => {
    const { lines, blocks } = doc(
      line('Intro') +
        line('Costs') +
        '<p>Figures</p>' +
        line('Intro') +
        heading(1, 'Intro', 10) +
        heading(1, 'Costs', 900),
    )
    expect(tocEntryTops(lines, [] as never, blocks)).toEqual([10, 900, 10])
  })

  it('a table of contents over a page break goes on matching', () => {
    const { lines, blocks } = doc(
      line('Costs') + gap + line('Costs') + heading(1, 'Costs', 1000) + heading(1, 'Costs', 2000),
    )
    expect(tocEntryTops(lines, [] as never, blocks)).toEqual([1000, 2000])
  })

  it('an entry takes a heading of its own level', () => {
    const { lines, blocks } = doc(
      line('Costs', { level: 1 }) +
        '<p>Figures</p>' +
        line('Costs', { level: 2 }) +
        heading(1, 'Costs', 1000) +
        heading(2, 'Costs', 2000),
    )
    expect(tocEntryTops(lines, [] as never, blocks)).toEqual([1000, 2000])
  })
})
