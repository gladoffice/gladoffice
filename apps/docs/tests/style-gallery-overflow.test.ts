// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Regression (feedback row 53): the home-tab style gallery clipped overflowing
// cards with no way to reach them. The gallery must show a "more styles"
// expander whenever cards are cut off, and the expander grid must list every style.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { mountNativeRibbon, type NativeRibbon } from './helpers/native-ribbon'

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  targets = new Set<Element>()
  constructor(private cb: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this)
  }
  observe(el: Element) {
    this.targets.add(el)
  }
  unobserve(el: Element) {
    this.targets.delete(el)
  }
  disconnect() {
    this.targets.clear()
  }
  static fire(el: Element) {
    for (const inst of FakeResizeObserver.instances) {
      if (inst.targets.has(el)) {
        inst.cb([{ target: el } as ResizeObserverEntry], inst as unknown as ResizeObserver)
      }
    }
  }
}

function makeEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'hello world' }] }],
    },
  })
}

/**
 * The gallery wraps whole cards onto a clipped second row; overflow detection
 * reads each card's offsetTop. jsdom has no layout, so emulate it: the first
 * `visibleCount` cards sit on row 0, the rest wrap to a second row.
 */
function setRowLayout(gallery: Element, visibleCount: number) {
  const cards = gallery.querySelectorAll<HTMLElement>('.style-card')
  cards.forEach((card, i) => {
    const row2 = i >= visibleCount
    Object.defineProperty(card, 'offsetTop', { configurable: true, value: row2 ? 66 : 0 })
    Object.defineProperty(card, 'offsetLeft', {
      configurable: true,
      value: (row2 ? i - visibleCount : i) * 78,
    })
    Object.defineProperty(card, 'offsetWidth', { configurable: true, value: 74 })
  })
}

describe('style gallery overflow', () => {
  let editor: Editor
  let ribbon: NativeRibbon
  let container: HTMLElement

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
    editor = makeEditor()
    ribbon = mountNativeRibbon(editor, 'en')
    container = ribbon.container
  })

  afterEach(() => {
    ribbon.dispose()
    editor.destroy()
    FakeResizeObserver.instances.length = 0
    vi.unstubAllGlobals()
  })

  it('shows no expander while every card fits', () => {
    expect(container.querySelector('.style-gallery')).not.toBeNull()
    // without a document: Word's 23 built-ins (docs/spec/docs-built-in-styles.md)
    expect(container.querySelectorAll('.style-gallery .style-card').length).toBe(23)
    expect(container.querySelector('.style-gallery-more')).toBeNull()
  })

  it('shows the expander when cards wrap out of view and hides it when they fit again', () => {
    const gallery = container.querySelector('.style-gallery')!
    const wrap = gallery.parentElement!
    setRowLayout(gallery, 2)
    flushSync(() => FakeResizeObserver.fire(wrap))
    expect(container.querySelector('.style-gallery-more')).not.toBeNull()
    // the gallery is capped right after the last visible card (2 × 78 - 4 gap)
    expect((gallery as HTMLElement).style.maxWidth).toBe('152px')

    setRowLayout(gallery, 23)
    flushSync(() => FakeResizeObserver.fire(wrap))
    expect(container.querySelector('.style-gallery-more')).toBeNull()
    expect((gallery as HTMLElement).style.maxWidth).toBe('')
  })

  it('expander opens a grid with every style, and picking one applies it and closes', () => {
    const gallery = container.querySelector('.style-gallery')!
    setRowLayout(gallery, 2)
    flushSync(() => FakeResizeObserver.fire(gallery.parentElement!))

    const more = container.querySelector<HTMLButtonElement>('.style-gallery-more')!
    expect(more.getAttribute('aria-label')).toBeTruthy()
    flushSync(() => more.click())

    const menu = container.querySelector('.style-gallery-menu')!
    const cards = menu.querySelectorAll<HTMLButtonElement>('.style-card')
    // Word's built-ins: nothing is dropped
    expect(cards.length).toBe(23)

    editor.commands.setTextSelection(3)
    flushSync(() => cards[2].click()) // Heading 1, after Normal and No Spacing
    expect(editor.isActive('docHeading', { level: 1 })).toBe(true)
    expect(container.querySelector('.style-gallery-menu')).toBeNull()
  })
})

it('keeps the Styles group as wide without the expander as with it', () => {
  const css = readFileSync(join(__dirname, '../src/renderer/styles.css'), 'utf8')
  const rule = (selector: string) =>
    new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(
      css,
    )?.[1] ?? ''
  const px = (body: string, property: string) => {
    const value = new RegExp(`(?:^|;|\\s)${property}:\\s*([^;]+);`).exec(body)?.[1] ?? ''
    const sum = value.replace(/^calc\((.*)\)$/, '$1')
    return sum.split('+').reduce((total, term) => {
      const [a, b] = term.split('*').map((part) => parseFloat(part))
      return total + (b === undefined ? a : a * b)
    }, 0)
  }
  const gallery = px(rule('.style-gallery'), 'min-width')
  const alone = px(
    rule('.style-gallery-wrap:not(:has(> .style-gallery-more)) > .style-gallery'),
    'min-width',
  )
  const expander = px(rule('.style-gallery-more'), 'width')
  const gap = px(rule('.style-gallery-wrap'), 'gap')
  expect(gallery).toBe(3 * 74 + 2 * 4)
  // the expander appears after the ribbon folded its groups; it must not widen the row then
  expect(alone).toBe(gallery + gap + expander)
})
