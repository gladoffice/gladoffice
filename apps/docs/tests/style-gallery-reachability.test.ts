// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, tick, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import type { StyleInfo } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import Gallery from '../src/web-svelte/StyleGallery.svelte'
import { mountSvelte } from './helpers/mount-svelte'

vi.mock('react', () => {
  throw new Error('Style gallery must render without React')
})
class GalleryResizeObserver {
  static instances: GalleryResizeObserver[] = []
  targets = new Set<Element>()
  constructor(private callback: ResizeObserverCallback) {
    GalleryResizeObserver.instances.push(this)
  }
  observe(element: Element) {
    this.targets.add(element)
  }
  disconnect() {
    this.targets.clear()
  }
  static fire(element: Element) {
    for (const observer of [...this.instances])
      if (observer.targets.has(element))
        observer.callback(
          [{ target: element } as ResizeObserverEntry],
          observer as unknown as ResizeObserver,
        )
  }
}
const disposers: (() => void)[] = []
let count = 3
let rtl = false
function cardIndex(element: HTMLElement) {
  return element.parentElement?.classList.contains('style-gallery')
    ? Array.from(element.parentElement.children).indexOf(element)
    : -1
}
beforeEach(() => {
  count = 3
  rtl = false
  vi.stubGlobal('ResizeObserver', GalleryResizeObserver)
  // Retain browser measurement semantics: visibility:hidden keeps its box; display:none does not.
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const index = cardIndex(this)
    return index < 0 || this.hidden || this.style.display === 'none'
      ? 0
      : Math.floor(index / count) * 66
  })
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const index = cardIndex(this)
    return index < 0 ? 0 : (rtl ? count - 1 - (index % count) : index % count) * 78
  })
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return cardIndex(this) < 0 || this.hidden || this.style.display === 'none' ? 0 : 74
  })
})
afterEach(() => {
  disposers
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose())
  GalleryResizeObserver.instances = []
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
function setup() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Style target' }] }],
    },
    editorProps: { handleScrollToSelection: () => true },
  })
  editor.commands.setTextSelection({ from: 1, to: 6 })
  disposers.push(() => editor.destroy())
  const ids = ['Heading1', 'Heading2', 'Hyperlink', 'ListParagraph', 'Normal']
  const styles = new Map(
    ids.map((styleId, index): [string, StyleInfo] => [
      styleId,
      {
        styleId,
        name: styleId,
        type: styleId === 'Hyperlink' ? 'character' : 'paragraph',
        isDefault: styleId === 'Normal',
        qFormat: true,
        uiPriority: index,
        ...(index < 2 ? { headingLevel: index + 1 } : {}),
      },
    ]),
  )
  const props: ComponentProps<typeof Gallery> = {
    editor,
    styles,
    fs: computeFormatState(editor),
    canEdit: true,
    hasDoc: true,
    lang: 'en',
    open: false,
    onOpen: (open: boolean) => view.update({ open }),
    commands: createCommandRegistry([]),
  }
  const view = mountSvelte(Gallery, props)
  disposers.push(view.cleanup)
  const gallery = view.container.querySelector<HTMLElement>('.style-gallery')!
  const cards = () => Array.from(gallery.querySelectorAll<HTMLButtonElement>('.style-card'))
  const more = () => view.container.querySelector<HTMLButtonElement>('.style-gallery-more')
  const resize = async (visible: number, observed: Element = gallery.parentElement!) => {
    count = visible
    GalleryResizeObserver.fire(observed)
    await tick()
  }
  return { ...view, editor, gallery, cards, more, resize, ids }
}
function visible(card: HTMLButtonElement) {
  expect(getComputedStyle(card).visibility).not.toBe('hidden')
  expect(card.hasAttribute('aria-hidden')).toBe(false)
  expect(card.tabIndex).toBe(0)
  expect(card.disabled).toBe(false)
}
function clipped(card: HTMLButtonElement) {
  expect(getComputedStyle(card).visibility).toBe('hidden')
  expect(card.getAttribute('aria-hidden')).toBe('true')
  expect(card.tabIndex).toBe(-1)
  expect(card.disabled).toBe(true)
  expect(card.hidden).toBe(false)
  expect(card.style.display).not.toBe('none')
  expect(card.offsetWidth).toBe(74)
}
it('Style gallery hides clipped inline cards from keyboard and accessibility without removing layout', () => {
  const view = setup()
  view.cards().slice(0, 3).forEach(visible)
  view.cards().slice(3).forEach(clipped)
  const before = view.editor.getJSON(),
    selection = view.editor.state.selection.toJSON()
  view.cards()[3].click()
  expect(view.editor.getJSON()).toEqual(before)
  expect(view.editor.state.selection.toJSON()).toEqual(selection)
  expect(view.gallery.style.maxWidth).toBe('230px')
})
it('Style gallery More retains and applies every clipped choice with undo', async () => {
  const view = setup(),
    before = view.editor.getJSON()
  flushSync(() => view.more()!.click())
  const choices = Array.from(
    view.container.querySelectorAll<HTMLButtonElement>('.style-gallery-menu .style-card'),
  )
  // every inline card, Word's built-ins included (docs/spec/docs-built-in-styles.md)
  const ids = choices.map((card) => card.dataset.styleId)
  expect(ids).toEqual(view.cards().map((card) => card.dataset.styleId))
  expect(ids).toEqual(expect.arrayContaining(view.ids))
  choices.forEach(visible)
  flushSync(() => choices[ids.indexOf('ListParagraph')].click())
  expect(view.editor.getAttributes('docParagraph').styleId).toBe('ListParagraph')
  expect(view.editor.state.selection.toJSON()).toEqual({ type: 'text', anchor: 1, head: 6 })
  expect(view.container.querySelector('.style-gallery-menu')).toBeNull()
  expect(view.editor.commands.undo()).toBe(true)
  expect(view.editor.getJSON()).toEqual(before)
  await tick()
})
it('Style gallery restores cards after width, language and density changes', async () => {
  const view = setup(),
    cards = view.cards()
  cards.slice(3).forEach(clipped)
  await view.resize(cards.length)
  view.cards().forEach(visible)
  expect(view.more()).toBeNull()
  expect(view.cards()).toEqual(cards)
  for (const [index, lang] of LANGS.entries()) {
    count = index % 2 ? 5 : 2
    const previous = view.props.lang
    view.update({ lang })
    // Only an unchanged first language needs an explicit initial resize.
    if (lang === previous) GalleryResizeObserver.fire(view.gallery.parentElement!)
    await tick()
    cards.slice(0, count).forEach(visible)
    cards.slice(count).forEach(clipped)
  }
  await view.resize(1)
  await view.resize(4, cards[0])
  cards.slice(0, 4).forEach(visible)
  clipped(cards[4])
  expect(view.gallery.style.maxWidth).toBe('308px')
  const observers = GalleryResizeObserver.instances.filter((observer) =>
    observer.targets.has(view.gallery),
  )
  expect(observers.length).toBeGreaterThan(0)
  view.cleanup()
  expect(observers.every((observer) => observer.targets.size === 0)).toBe(true)
})
it('Style gallery measures the complete first row in RTL', () => {
  rtl = true
  const view = setup()
  expect(view.gallery.style.maxWidth).toBe('230px')
  view.cards().slice(0, 3).forEach(visible)
  view.cards().slice(3).forEach(clipped)
})
it('Style gallery moves clipped card and removed launcher focus to visible controls', async () => {
  count = 5
  const view = setup(),
    selection = view.editor.state.selection.toJSON()
  view.cards()[4].focus()
  await view.resize(3)
  expect(document.activeElement).toBe(view.more())
  await view.resize(view.cards().length)
  expect(view.more()).toBeNull()
  expect(document.activeElement).toBe(view.cards()[0])
  expect(view.editor.state.selection.toJSON()).toEqual(selection)
})
it('Style gallery preserves a newer focus choice and cancels deferred focus on disposal', async () => {
  count = 5
  const view = setup(),
    other = document.body.appendChild(document.createElement('button'))
  view.cards()[4].focus()
  count = 3
  GalleryResizeObserver.fire(view.gallery.parentElement!)
  other.focus()
  await tick()
  expect(document.activeElement).toBe(other)
  await view.resize(5)
  view.cards()[4].focus()
  count = 3
  GalleryResizeObserver.fire(view.gallery.parentElement!)
  view.cleanup()
  other.focus()
  await tick()
  expect(document.activeElement).toBe(other)
})
it('Style gallery Escape restores visible focus after its overflow launcher disappears', async () => {
  const view = setup()
  flushSync(() => view.more()!.click())
  const choice = view.container.querySelector<HTMLButtonElement>('.style-gallery-menu .style-card')!
  choice.focus()
  await view.resize(view.cards().length)
  expect(document.activeElement).toBe(choice)
  flushSync(() =>
    choice.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  expect(view.container.querySelector('.style-gallery-menu')).toBeNull()
  expect(document.activeElement).toBe(view.cards()[0])
})
it('Style gallery does not measure the ribbon again when a new format state keeps its cards', async () => {
  // each new format state re-measured the ribbon: about 2 s of forced layout during a
  // 38-page PDF export (docs/spec/docs-pdf-export.md)
  const view = setup()
  const reads = vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')!.get!)
  const before = reads.mock.calls.length
  for (let i = 0; i < 5; i++) {
    view.update({ fs: computeFormatState(view.editor) })
    await tick()
  }
  expect(reads.mock.calls.length).toBe(before)
  view.cards().slice(0, 3).forEach(visible)
  view.cards().slice(3).forEach(clipped)
})
