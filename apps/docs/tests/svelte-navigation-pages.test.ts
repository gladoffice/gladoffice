// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { mount, unmount, flushSync, tick, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import Pages from '../src/web-svelte/NavigationPages.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { snapshotPages } from '../src/renderer/navigation-pages'
vi.mock('react', () => {
  throw new Error('Svelte thumbnails must not import React')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

it('Docs Svelte page thumbnails clone canvas blocks, filter hits and jump to the page', async () => {
  vi.useFakeTimers()
  HTMLElement.prototype.scrollIntoView = vi.fn()
  const resizeObservers: { element?: Element; disconnect: ReturnType<typeof vi.fn> }[] = []
  const intersectionObservers: { element?: Element; disconnect: ReturnType<typeof vi.fn> }[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      element?: Element
      disconnect = vi.fn()
      constructor() {
        resizeObservers.push(this)
      }
      observe(element: Element) {
        this.element = element
      }
    },
  )
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      element?: Element
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {
        intersectionObservers.push(this)
      }
      observe(element: Element) {
        this.element = element
        this.callback([{ isIntersecting: true }])
      }
      disconnect = vi.fn()
    },
  )
  const scroller = document.body.appendChild(document.createElement('div'))
  scroller.className = 'editor-scroll'
  const zoom = scroller.appendChild(document.createElement('div'))
  zoom.style.setProperty('--page-h', '100px')
  const wrap = zoom.appendChild(document.createElement('div'))
  wrap.className = 'page-wrap'
  const editor = new Editor({
    element: wrap,
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: ['first', 'second'].map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  const rect = (top: number, height: number, width = 200) => ({
    top,
    height,
    width,
    left: 0,
    right: width,
    bottom: top + height,
    x: 0,
    y: top,
    toJSON() {},
  })
  vi.spyOn(wrap, 'getBoundingClientRect').mockReturnValue(rect(0, 220))
  const gap = document.createElement('span')
  gap.className = 'page-gap'
  vi.spyOn(gap, 'getBoundingClientRect').mockReturnValue(rect(90, 30))
  editor.registerPlugin(
    new Plugin({
      props: {
        decorations(state) {
          return DecorationSet.create(state.doc, [Decoration.widget(6, () => gap)])
        },
      },
    }),
  )
  const blocks = [...editor.view.dom.children] as HTMLElement[]
  vi.spyOn(blocks[0], 'getBoundingClientRect').mockReturnValue(rect(0, 30))
  vi.spyOn(blocks[1], 'getBoundingClientRect').mockReturnValue(rect(120, 30))
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ top: 125, bottom: 140, left: 0, right: 1 })
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps<ComponentProps<typeof Pages>>({
    editor,
    zoom: 1,
    width: 232,
    layoutVersion: 1,
    currentPage: 1,
    hitPositions: null,
    lang: 'en',
  })
  const component = mount(Pages, { target, props })
  flushSync()
  try {
    expect(target.textContent).toContain('Preparing pages')
    await vi.advanceTimersByTimeAsync(300)
    await tick()
    expect(target.querySelectorAll('.nav-thumb')).toHaveLength(2)
    expect(target.querySelectorAll('.nav-thumb-page')[0].textContent).toBe('first')
    expect(target.querySelectorAll('.nav-thumb-page')[1].textContent).toBe('second')
    expect(target.querySelector('.nav-thumb-page')!.hasAttribute('inert')).toBe(true)
    target.querySelectorAll<HTMLButtonElement>('.nav-thumb')[1].click()
    expect(editor.state.selection.$from.parent.textContent).toBe('second')
    expect(scroller.scrollTop).toBe(112)
    props.currentPage = 2
    props.hitPositions = [8]
    await tick()
    expect(target.querySelectorAll('.nav-thumb')).toHaveLength(1)
    expect(target.querySelector('.nav-thumb')!.getAttribute('aria-current')).toBe('page')
    expect(target.querySelector('.nav-thumb')!.classList.contains('hit')).toBe(true)
    props.zoom = 2
    props.layoutVersion++
    await vi.advanceTimersByTimeAsync(300)
    await tick()
    // the page picture's address holds a semicolon
    zoom.style.setProperty('--page-picture', 'url("data:image/png;base64,AAAA")')
    expect(snapshotPages(editor.view.dom, 2)).toMatchObject({
      pageW: 100,
      vars: '--page-h:100px;--page-picture:url("data:image/png;base64,AAAA")',
    })
    props.hitPositions = []
    await tick()
    expect(target.querySelectorAll('.nav-thumb')).toHaveLength(0)
  } finally {
    await unmount(component)
    editor.destroy()
  }
  expect(
    resizeObservers.find((observer) => observer.element === wrap)?.disconnect,
  ).toHaveBeenCalledOnce()
  expect(intersectionObservers.length).toBeGreaterThanOrEqual(2)
  for (const observer of intersectionObservers.filter((observer) =>
    observer.element?.matches('.nav-thumb'),
  ))
    expect(observer.disconnect).toHaveBeenCalledOnce()
})
