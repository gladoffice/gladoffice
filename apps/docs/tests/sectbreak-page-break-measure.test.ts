// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { measureBlocks } from '@gladoffice/docs-core/pagination'

const rectOf = (top: number, height: number) =>
  ({
    top,
    height,
    bottom: top + height,
    left: 0,
    right: 100,
    width: 100,
    x: 0,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect

// heading, the zero-height section-break strip (with or without a page break), summary
function flow(withBreak: boolean) {
  const pm = document.createElement('div')
  const add = (html: string, top: number, height: number, cls?: string, idx?: string) => {
    const el = document.createElement(cls ? 'div' : 'p')
    el.innerHTML = html
    if (cls) el.className = cls
    if (idx) el.setAttribute('data-idx', idx)
    el.getBoundingClientRect = () => rectOf(top, height)
    pm.appendChild(el)
  }
  add('Section 6', 0, 60)
  add(
    '<span class="doc-sectbreak-label">Section break</span>' +
      (withBreak ? '<div class="doc-field-pagebreak"><span>Page break</span></div>' : ''),
    60,
    0,
    'doc-protected doc-protected-sectbreak',
    '7',
  )
  add('Summary', 60, 20)
  return pm
}

describe('section-break paragraph with a page break (docs-word-fidelity 4)', () => {
  it('a section-break strip holding a page break turns the page after it', () => {
    const pm = flow(true)
    const { blocks } = measureBlocks(pm, 0, 1, new Set([pm.children[1]!]))
    expect(blocks.map((b) => b.section)).toEqual([0, 0, 1])
    expect(blocks[1].breakAfter).toBe(true)
  })

  it('an empty section-break strip stays out of the flow', () => {
    const pm = flow(false)
    const { blocks } = measureBlocks(pm, 0, 1, new Set([pm.children[1]!]))
    expect(blocks.map((b) => b.section)).toEqual([0, 1])
  })
})

it("the editor's caret separator beside a page break is no picture", () => {
  const pm = document.createElement('div')
  pm.innerHTML =
    '<p><img class="ProseMirror-separator" alt=""><br class="doc-page-br"><br class="ProseMirror-trailingBreak"></p>'
  pm.firstElementChild!.getBoundingClientRect = () => rectOf(0, 22)
  expect(measureBlocks(pm, 0, 1).blocks[0].breakOnlyLineH).toBe(22)
})
