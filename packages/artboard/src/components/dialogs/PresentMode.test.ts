// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createImage, createPage, createText } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PresentMode from './PresentMode.svelte'

const built = createText({
  id: 'built',
  animation: { effect: 'fade', duration: 300, delay: 0, trigger: 'click', order: 0 },
})
const linker = createText({ id: 'linker' })
const web = createText({ id: 'web', link: { url: 'https://example.com' } })
const script = createText({ id: 'script', link: { url: 'javascript:alert(1)' } })

beforeEach(() => {
  const doc = createDocument({ width: 800, height: 600 })
  const second = createPage()
  second.elements = [createText({ id: 'on-two' })]
  doc.pages[0].elements = [built, { ...linker, link: { page: second.id } }, web, script]
  doc.pages.push(second)
  editor.loadDoc(doc)
  editor.setPageIndex(0)
  ui.presenting = true
  render(PresentMode)
  flushSync()
})
afterEach(() => {
  ui.presenting = false
})

const key = (k: string) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
  flushSync()
}
const click = (id: string) => {
  node(id)?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 10 }))
  flushSync()
}
const node = (id: string) => document.querySelector(`[data-el-id="${id}"]`) as HTMLElement | null
const counter = () => document.body.textContent?.match(/(\d+) \/ 2/)?.[1]

describe('PresentMode', () => {
  it('reveals click builds before turning the page', () => {
    expect(node('built')?.classList.contains('oab-anim-hidden')).toBe(true)
    key('ArrowRight')
    expect(counter()).toBe('1')
    expect(node('built')?.classList.contains('oab-anim-hidden')).toBe(false)
    key('ArrowRight')
    expect(counter()).toBe('2')
    expect(node('on-two')).not.toBeNull()
  })

  it('going back shows the previous page finished', () => {
    key('ArrowRight')
    key('ArrowRight')
    key('ArrowLeft')
    expect(counter()).toBe('1')
    expect(node('built')?.classList.contains('oab-anim-hidden')).toBe(false)
  })

  it('follows a link to another page', () => {
    click('linker')
    expect(counter()).toBe('2')
  })

  it('opens web links in a new tab, never script links', () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    click('web')
    expect(open).toHaveBeenCalledWith('https://example.com', '_blank', 'noopener')
    open.mockClear()
    click('script')
    expect(open).not.toHaveBeenCalled()
    open.mockRestore()
  })

  it('long pages scroll with the arrow keys and open at the top', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0].height = 4000
    doc.pages.push(createPage())
    doc.pages[1].height = 4000
    const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
    const scrolled: number[] = []
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set: (v: number) => void scrolled.push(v),
    })
    try {
      editor.loadDoc(doc)
      flushSync()
      key('ArrowDown')
      expect(counter()).toBe('1')
      key('ArrowRight')
      expect(counter()).toBe('2')
      expect(scrolled).toContain(0)
    } finally {
      if (desc) Object.defineProperty(Element.prototype, 'scrollTop', desc)
    }
  })
})

describe('zoom', () => {
  it('a slide zoom jumps to its slide and returns; a section zoom plays the section', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const pages = [createPage(), createPage(), createPage(), createPage()]
    doc.pages = pages
    doc.sections = [
      { id: 'a', name: 'A', start: pages[0]!.id },
      { id: 'b', name: 'B', start: pages[2]!.id },
    ]
    const png = 'data:image/png;base64,iVBORw0KGgo='
    pages[0]!.elements = [
      createImage({
        id: 'slide-zoom',
        src: png,
        link: { page: pages[3]!.id },
        zoom: { kind: 'slide', return: true },
      }),
      createImage({
        id: 'section-zoom',
        src: png,
        link: { page: pages[2]!.id },
        zoom: { kind: 'section', section: 'b', return: true },
      }),
    ]
    editor.loadDoc(doc)
    editor.setPageIndex(0)
    flushSync()
    const count = () => document.body.textContent?.match(/(\d+) \/ 4/)?.[1]
    click('slide-zoom')
    expect(count()).toBe('4')
    // after its slide, back to the zoom's
    key('ArrowRight')
    expect(count()).toBe('1')
    click('section-zoom')
    expect(count()).toBe('3')
    key('ArrowRight')
    expect(count()).toBe('4')
    key('ArrowRight')
    expect(count()).toBe('1')
  })
})

describe('Morph', () => {
  it('a morph slide tweens what the slides share and fades the rest of the old one', () => {
    const doc = createDocument({ width: 800, height: 600 })
    const second = createPage()
    second.transition = { effect: 'morph', duration: 800 }
    doc.pages[0].elements = [
      createText({ id: 'title', text: 'Same', x: 10 }),
      createText({ id: 'gone', text: 'Only here' }),
    ]
    second.elements = [createText({ id: 'title-2', text: 'Same', x: 300 })]
    doc.pages.push(second)
    const animate = vi.fn(() => ({}) as Animation)
    Element.prototype.animate = animate as never
    try {
      editor.loadDoc(doc)
      editor.setPageIndex(0)
      flushSync()
      key('End')
      key('Home')
      key('ArrowRight')
      // the title travels from x 10 to x 300
      const frames = animate.mock.calls.find(
        (c) => (c as unknown[])[0] && JSON.stringify((c as unknown[])[0]).includes('"left":"10px"'),
      )
      expect(frames).toBeTruthy()
      const ghost = document.querySelector('[data-morph-from]')!
      expect(ghost.querySelector('[data-el-id="gone"]')).not.toBeNull()
      expect(ghost.querySelector('[data-el-id="title"]')).toBeNull()
    } finally {
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })
})
