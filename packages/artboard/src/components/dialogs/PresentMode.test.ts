// SPDX-License-Identifier: Apache-2.0
// From artboard (MIT, same author as GladOffice); see NOTICE.
// @vitest-environment jsdom
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage, createText } from '../../utils/factory'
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
