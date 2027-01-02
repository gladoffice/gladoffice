// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// What a layer's capture clones (docs/spec/editors/design-animation.md, Capture extent and
// scale, Clone cost).
import { describe, expect, it, vi } from 'vitest'
import { buildTimeline } from '../../animation/timeline'
import { createPage } from '../../utils/factory'
import { decodeAtOnce } from '../rasterize'
import { captureFilter, loadedSandbox, openPage } from './layers'

const createContext = vi.hoisted(() => vi.fn())
vi.mock('modern-screenshot', () => ({ createContext }))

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

describe('openPage', () => {
  it("a layer's photos are decoded as its picture is drawn", async () => {
    Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() } })
    createContext.mockRejectedValue(new Error('far enough'))
    const page = createPage()
    await expect(openPage(page, 800, 600, buildTimeline(page), { scale: 1 })).rejects.toThrow(
      'far enough',
    )
    expect(createContext.mock.calls[0]![1].onCloneNode).toBe(decodeAtOnce)
  })
})

describe('loadedSandbox', () => {
  it("a capture's style sandbox is handed over only once its page has loaded", async () => {
    let done = false
    const ready = loadedSandbox(document).then((frame) => ((done = true), frame))
    const frame = document.body.querySelector('iframe')!
    expect(frame.srcdoc).toContain('<body>')
    expect(frame.style.visibility).toBe('hidden')
    await Promise.resolve()
    expect(done).toBe(false)
    frame.dispatchEvent(new Event('load'))
    expect(await ready).toBe(frame)
    frame.remove()
  })
})
