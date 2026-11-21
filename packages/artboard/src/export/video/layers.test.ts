// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// What a layer's capture clones (docs/spec/editors/design-animation.md, Capture extent and
// scale, Clone cost).
import { describe, expect, it } from 'vitest'
import { captureFilter } from './layers'

/** the nodes a clone filtered by `keep` would hold, as ids or tag names */
function cloned(root: Element, keep: (n: Node) => boolean): string[] {
  const out: string[] = []
  const walk = (n: Element) => {
    for (const c of n.children) {
      if (!keep(c)) continue
      out.push(c.getAttribute('data-el-id') ?? c.getAttribute('data-para-index') ?? c.tagName)
      walk(c)
    }
  }
  walk(root)
  return out
}

describe('captureFilter', () => {
  it("a layer's capture leaves out the elements that paint nothing in it", () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <svg data-defs></svg>
      <div data-el-id="a"><svg><path/></svg></div>
      <div data-el-id="g">
        <div>
          <div data-el-id="b"><svg><path/></svg></div>
          <div data-el-id="c"><svg><path/></svg></div>
        </div>
      </div>
      <div data-el-id="t"><p data-para-index="0">one</p><p data-para-index="1">two</p></div>
      <div data-el-id="d"><svg><path/></svg></div>`
    const el = (id: string) => root.querySelector(`[data-el-id="${id}"]`)!
    const para = (i: number) => root.querySelector(`[data-para-index="${i}"]`)!

    // an element in a group: it, its group and what is not an element (defs, wrappers)
    expect(cloned(root, captureFilter([el('c')]))).toEqual(['svg', 'g', 'DIV', 'c', 'svg', 'path'])
    // a paragraph of its own: its text element whole, so its lines keep their place
    expect(cloned(root, captureFilter([para(1)]))).toEqual(['svg', 't', '0', '1'])
    // the elements of a still layer
    expect(cloned(root, captureFilter([el('a'), el('d')]))).toEqual([
      'svg',
      'a',
      'svg',
      'path',
      'd',
      'svg',
      'path',
    ])
  })
})
