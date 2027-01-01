// SPDX-License-Identifier: Apache-2.0
// The e-book reader's controls (docs/spec/viewers.md, E-book): page turns by buttons and
// keys, the progress slider, the side panel with Contents, Bookmarks and Notes, highlights
// and the appearance, on the reader with a stand-in for foliate-js's view that records what
// it is asked (jsdom lays out no book).
import { flushSync, mount, tick, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { FoliateBook } from '../src/foliate'
import { loadAppearance, loadBook } from '../src/reader-state'
import { createFront } from '@gladoffice/platform/front'

const seen = vi.hoisted(() => ({ calls: [] as unknown[][], view: null as HTMLElement | null }))
vi.mock('../src/vendor/foliate-js/overlayer.js', () => ({ Overlayer: { highlight: () => {} } }))
vi.mock('../src/vendor/foliate-js/view.js', () => {
  class FakeView extends HTMLElement {
    renderer = Object.assign(document.createElement('div'), {
      css: '',
      setStyles(css: string) {
        this.css = css
      },
    })
    book: unknown
    constructor() {
      super()
      seen.view = this
    }
    async open(book: unknown) {
      this.book = book
    }
    async init(options: unknown) {
      seen.calls.push(['init', options])
    }
    close() {}
    getCFI(index: number, range: Range) {
      return `epubcfi(/6/${2 * (index + 1)}!/4/2,/1:0,/1:${range.toString().length})`
    }
  }
  for (const name of [
    'goTo',
    'goToFraction',
    'goLeft',
    'goRight',
    'prev',
    'next',
    'addAnnotation',
    'deleteAnnotation',
  ])
    Object.defineProperty(FakeView.prototype, name, {
      value(...args: unknown[]) {
        seen.calls.push([name, ...args])
        return Promise.resolve()
      },
    })
  customElements.define('foliate-view', FakeView)
  return {}
})

const { default: EbookViewer } = await import('../src/EbookViewer.svelte')

const book: FoliateBook = {
  toc: [
    { label: 'Chapter One', href: 'c1.xhtml' },
    { label: 'Chapter Two', href: 'c2.xhtml' },
  ],
}

let target: HTMLElement
let app: ReturnType<typeof mount> | undefined
beforeEach(() => {
  localStorage.clear()
  seen.calls.length = 0
  vi.stubGlobal(
    'matchMedia',
    () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as never,
  )
})
afterEach(() => {
  if (app) void unmount(app)
  app = undefined
  target?.remove()
  vi.unstubAllGlobals()
})

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  flushSync()
}

async function open(key = 'book-1') {
  target = document.body.appendChild(document.createElement('div'))
  app = mount(EbookViewer, { target, props: { book, stateKey: key, lang: 'en' } })
  await settle()
  const view = seen.view as HTMLElement & { renderer: HTMLElement & { css: string } }
  const named = (label: string) =>
    target.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
  const button = (text: string) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent!.trim() === text,
    )!
  const relocate = async (cfi: string, label: string, fraction: number) => {
    view.dispatchEvent(
      new CustomEvent('relocate', {
        detail: {
          cfi,
          fraction,
          tocItem: { label, href: label === 'Chapter One' ? 'c1.xhtml' : 'c2.xhtml' },
        },
      }),
    )
    await settle()
  }
  const called = (name: string) => seen.calls.filter((c) => c[0] === name).map((c) => c.slice(1))
  return { view, named, button, relocate, called }
}

test('Previous and Next page turn the page through the view', async () => {
  const { named, called } = await open()
  named('Next page').click()
  named('Next page').click()
  named('Previous page').click()
  await settle()
  expect(called('goRight')).toHaveLength(2)
  expect(called('goLeft')).toHaveLength(1)
})

test('a page turn asked for while the last one settles follows it; a held key adds none', async () => {
  const { view, named } = await open()
  // the view ignores a turn while one runs, as foliate-js's paginator does
  let turned = 0
  let finish: (() => void) | undefined
  const turn = () => {
    if (finish) return Promise.resolve()
    turned += 1
    return new Promise<void>((resolve) => {
      finish = () => {
        finish = undefined
        resolve()
      }
    })
  }
  Object.defineProperties(view, { goRight: { value: turn }, next: { value: turn } })
  const next = async () => {
    finish!()
    await settle()
  }
  named('Next page').click()
  named('Next page').click()
  await settle()
  expect(turned).toBe(1)
  await next()
  expect(turned).toBe(2)
  const shell = target.querySelector<HTMLElement>('.eb')!
  const down = (repeat: boolean) =>
    shell.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', repeat, bubbles: true }))
  down(true)
  down(true)
  await next()
  expect(turned).toBe(2)
  // with nothing running, a held key turns
  down(true)
  await settle()
  expect(turned).toBe(3)
  await next()
})

test('Page Up and Down turn by a page, the arrows left and right; modified keys are left alone', async () => {
  const { called } = await open()
  const shell = target.querySelector<HTMLElement>('.eb')!
  const key = (init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
    shell.dispatchEvent(event)
    return event.defaultPrevented
  }
  expect(key({ key: 'PageDown' })).toBe(true)
  expect(key({ key: 'PageUp' })).toBe(true)
  expect(key({ key: 'PageDown' })).toBe(true)
  expect(key({ key: 'ArrowLeft' })).toBe(true)
  await settle()
  expect(called('next')).toHaveLength(2)
  expect(called('prev')).toHaveLength(1)
  expect(called('goLeft')).toHaveLength(1)
  expect(key({ key: 'PageDown', ctrlKey: true })).toBe(false)
  expect(called('next')).toHaveLength(2)
})

test('the progress slider jumps to that place in the book and shows where it is', async () => {
  const { named, called, relocate } = await open()
  const slider = named('Reading progress') as unknown as HTMLInputElement
  slider.value = '640'
  slider.dispatchEvent(new Event('change', { bubbles: true }))
  expect(called('goToFraction')).toEqual([[0.64]])
  await relocate('epubcfi(/6/4!/4/2)', 'Chapter Two', 0.64)
  expect(slider.value).toBe('640')
  expect(target.querySelector('.eb-foot .eb-value')!.textContent).toBe('64%')
  expect(target.querySelector('.eb-where')!.textContent).toBe('Chapter Two')
})

test('the Contents tab lists the chapters, marks the current one and goes to the one clicked', async () => {
  const { named, button, called, relocate } = await open()
  await relocate('epubcfi(/6/2!/4/2)', 'Chapter One', 0.1)
  named('Contents, bookmarks and notes').click()
  flushSync()
  const tab = (name: string) =>
    [...target.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (b) => b.textContent === name,
    )!
  expect(tab('Contents').getAttribute('aria-selected')).toBe('true')
  expect(button('Chapter One').getAttribute('aria-current')).toBe('location')
  button('Chapter Two').click()
  expect(called('goTo')).toEqual([['c2.xhtml']])
  tab('Bookmarks').click()
  flushSync()
  expect(tab('Bookmarks').getAttribute('aria-selected')).toBe('true')
  expect(target.querySelector('.eb-list')!.textContent).toContain('No bookmarks yet')
  tab('Notes').click()
  flushSync()
  expect(target.querySelector('.eb-list')!.textContent).toContain('No highlights yet')
  named('Contents, bookmarks and notes').click()
  flushSync()
  expect(target.querySelector('.eb-panel')).toBeNull()
})

test('Escape closes the side panel and the appearance, so a phone gets its page back', async () => {
  const { named, called } = await open()
  const escape = (on: Element) => {
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    on.dispatchEvent(event)
    flushSync()
    return event.defaultPrevented
  }
  // on a phone the panel lies over the page and its Previous page button
  named('Contents, bookmarks and notes').click()
  flushSync()
  // the panel's button is a disclosure: it says the panel is open and which it is
  const opened = named('Contents, bookmarks and notes')
  expect(opened.getAttribute('aria-expanded')).toBe('true')
  expect(target.querySelector('.eb-panel')!.id).toBe(opened.getAttribute('aria-controls'))
  const tab = target.querySelector<HTMLButtonElement>('[role="tab"]')!
  tab.focus()
  // the tab list takes the arrow keys, and Tab enters it once
  tab.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }),
  )
  expect(document.activeElement?.textContent).toBe('Bookmarks')
  // and the page stays
  await settle()
  expect(called('goRight')).toHaveLength(0)
  expect(
    [...target.querySelectorAll('[role="tab"]')].map((el) => (el as HTMLElement).tabIndex),
  ).toEqual([0, -1, -1])
  expect(escape(tab)).toBe(true)
  expect(target.querySelector('.eb-panel')).toBeNull()
  const toggle = named('Contents, bookmarks and notes')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(toggle.hasAttribute('aria-pressed')).toBe(false)
  // the focus goes back to the panel's button, inside the reader, whose page keys turn pages
  expect(document.activeElement).toBe(toggle)
  named('Appearance').click()
  flushSync()
  expect(escape(named('Appearance'))).toBe(true)
  expect(target.querySelector('.eb-appearance')).toBeNull()
  expect(named('Appearance').getAttribute('aria-expanded')).toBe('false')
  // with nothing open, Escape is left to the app
  expect(escape(named('Appearance'))).toBe(false)
})

test('a bookmark marks the page, is listed, goes back to it and can be removed', async () => {
  const { named, button, called, relocate } = await open()
  const place = 'epubcfi(/6/4!/4/2/1:0)'
  await relocate(place, 'Chapter Two', 0.5)
  named('Bookmark this page').click()
  flushSync()
  expect(named('Remove the bookmark').getAttribute('aria-pressed')).toBe('true')
  expect(loadBook('book-1').bookmarks).toEqual([{ cfi: place, label: 'Chapter Two' }])
  // elsewhere the button offers a new bookmark; the panel lists the one made
  await relocate('epubcfi(/6/2!/4/2)', 'Chapter One', 0.1)
  expect(named('Bookmark this page').getAttribute('aria-pressed')).toBe('false')
  named('Contents, bookmarks and notes').click()
  flushSync()
  ;[...target.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((b) => b.textContent === 'Bookmarks')!
    .click()
  flushSync()
  button('Chapter Two').click()
  expect(called('goTo')).toEqual([[place]])
  button('Delete').click()
  flushSync()
  expect(loadBook('book-1').bookmarks).toEqual([])
  expect(target.querySelector('.eb-list')!.textContent).toContain('No bookmarks yet')
  // the bar's button takes a bookmark away as well
  await relocate(place, 'Chapter Two', 0.5)
  named('Bookmark this page').click()
  flushSync()
  named('Remove the bookmark').click()
  flushSync()
  expect(loadBook('book-1').bookmarks).toEqual([])
})

test('the appearance sets the font size, line spacing, page colours and layout, and is kept', async () => {
  const { view, named, button } = await open()
  const css = () => view.renderer.css
  named('Appearance').click()
  flushSync()
  expect(css()).toContain('font-size:100%')
  named('Larger text').click()
  flushSync()
  expect(css()).toContain('font-size:110%')
  named('Smaller text').click()
  named('Smaller text').click()
  flushSync()
  expect(css()).toContain('font-size:90%')
  // the shared Select: open its list, click the row
  target.querySelector<HTMLElement>('.eb-appearance [role="combobox"]')!.click()
  flushSync()
  target.querySelector<HTMLElement>('.eb-appearance [role="option"][data-value="1.8"]')!.click()
  flushSync()
  expect(css()).toContain('line-height:1.8')
  button('Sepia').click()
  flushSync()
  expect(css()).toContain('background:#f4ecd8')
  expect(button('Sepia').getAttribute('aria-checked')).toBe('true')
  button('Night').click()
  flushSync()
  expect(css()).toContain('background:#1c1c1e')
  expect(css()).toContain('color-scheme:dark')
  expect(view.renderer.getAttribute('flow')).toBe('paginated')
  button('Scrolled').click()
  flushSync()
  expect(view.renderer.getAttribute('flow')).toBe('scrolled')
  expect(loadAppearance()).toMatchObject({
    fontSize: 90,
    lineHeight: 1.8,
    pages: 'night',
    flow: 'scrolled',
  })
})

test('a selection is highlighted or noted; notes are listed, edited, followed and deleted', async () => {
  const { view, button, called } = await open()
  // a page of the book, in a frame of its own as foliate-js shows it
  const frame = document.body.appendChild(document.createElement('iframe'))
  const doc = frame.contentDocument!
  doc.body.innerHTML = '<p>Call me Ishmael.</p><p>Some years ago.</p>'
  view.dispatchEvent(new CustomEvent('load', { detail: { doc, index: 0 } }))
  const select = (p: number) => {
    const range = doc.createRange()
    range.selectNodeContents(doc.querySelectorAll('p')[p]!)
    const selection = doc.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    doc.dispatchEvent(new Event('pointerup'))
    flushSync()
  }
  select(0)
  button('Highlight').click()
  await settle()
  const first = 'epubcfi(/6/2!/4/2,/1:0,/1:16)'
  expect(called('addAnnotation')).toEqual([[{ value: first }]])
  expect(loadBook('book-1').notes).toEqual([
    { cfi: first, text: 'Call me Ishmael.', color: 'yellow' },
  ])
  // the selection is used up
  expect(doc.getSelection()!.isCollapsed).toBe(true)
  expect(target.querySelector('.eb-selection')).toBeNull()

  // Add note highlights too and opens the note for writing
  select(1)
  ;[...target.querySelectorAll<HTMLButtonElement>('.eb-selection button')]
    .find((b) => b.textContent === 'Add note')!
    .click()
  await settle()
  expect(target.querySelector('.eb-panel')).not.toBeNull()
  const notes = () => [...target.querySelectorAll('.eb-note')]
  expect(notes()).toHaveLength(2)
  // the new note (the second) is open for writing
  expect(notes()[0]!.querySelector('textarea')).toBeNull()
  const area = notes()[1]!.querySelector<HTMLTextAreaElement>('textarea')!
  area.value = 'Opening line'
  area.dispatchEvent(new Event('input', { bubbles: true }))
  expect(loadBook('book-1').notes[1]!.note).toBe('Opening line')
  // the first highlight's Add note opens its own field
  notes()[0]!.querySelector<HTMLButtonElement>('.eb-small')!.click()
  flushSync()
  expect(notes()[0]!.querySelector('textarea')).not.toBeNull()

  button('“Call me Ishmael.”').click()
  expect(called('goTo')).toEqual([[first]])
  notes()[0]!.querySelectorAll<HTMLButtonElement>('.eb-small')[0]!.click()
  await settle()
  expect(called('deleteAnnotation')).toEqual([[{ value: first }]])
  expect(loadBook('book-1').notes.map((n) => n.text)).toEqual(['Some years ago.'])
  frame.remove()
})

test("a page's links lose the ping they name, in every browser", async () => {
  const { view } = await open()
  const doc = document.body.appendChild(document.createElement('iframe')).contentDocument!
  doc.body.innerHTML =
    '<a href="https://example.com/" ping="https://tracker.example/">out</a>' +
    '<map><area href="c2.xhtml" ping="/ping"></map>'
  view.dispatchEvent(new CustomEvent('load', { detail: { doc, index: 0 } }))
  expect(doc.querySelectorAll('[ping]')).toHaveLength(0)
  expect(doc.querySelector('a')!.getAttribute('href')).toBe('https://example.com/')
})

test('a book closed right after a page turn keeps that place', async () => {
  const { relocate } = await open('book-3')
  await relocate('epubcfi(/6/4!/4/2)', 'Chapter Two', 0.5)
  await unmount(app!)
  app = undefined
  expect(loadBook('book-3')).toMatchObject({ position: 'epubcfi(/6/4!/4/2)', fraction: 0.5 })
})

test('a browser tab closed, reloaded or hidden right after a page turn keeps that place', async () => {
  const { relocate } = await open('book-4')
  const kept = () => loadBook('book-4').position
  await relocate('epubcfi(/6/4!/4/2)', 'Chapter Two', 0.5)
  expect(kept()).toBeUndefined()
  window.dispatchEvent(new Event('pagehide'))
  expect(kept()).toBe('epubcfi(/6/4!/4/2)')
  await relocate('epubcfi(/6/4!/4/6)', 'Chapter Two', 0.6)
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  document.dispatchEvent(new Event('visibilitychange'))
  visibility.mockRestore()
  expect(kept()).toBe('epubcfi(/6/4!/4/6)')
})

test('a book opens again at its place with its highlights drawn', async () => {
  const { relocate, view } = await open('book-2')
  expect(seen.calls.find((c) => c[0] === 'init')).toEqual(['init', { showTextStart: true }])
  const frame = document.body.appendChild(document.createElement('iframe'))
  const doc = frame.contentDocument!
  doc.body.innerHTML = '<p>Call me Ishmael.</p>'
  view.dispatchEvent(new CustomEvent('load', { detail: { doc, index: 0 } }))
  const range = doc.createRange()
  range.selectNodeContents(doc.querySelector('p')!)
  doc.getSelection()!.addRange(range)
  doc.dispatchEvent(new Event('pointerup'))
  flushSync()
  ;[...target.querySelectorAll<HTMLButtonElement>('.eb-selection button')][0]!.click()
  await relocate('epubcfi(/6/4!/4/2)', 'Chapter Two', 0.5)
  // the place is kept a moment after the last turn
  await new Promise((resolve) => setTimeout(resolve, 600))
  void unmount(app!)
  app = undefined
  frame.remove()
  seen.calls.length = 0
  await open('book-2')
  expect(seen.calls.find((c) => c[0] === 'init')).toEqual([
    'init',
    { lastLocation: 'epubcfi(/6/4!/4/2)' },
  ])
  expect(seen.calls.filter((c) => c[0] === 'addAnnotation')).toEqual([
    ['addAnnotation', { value: 'epubcfi(/6/2!/4/2,/1:0,/1:16)' }],
  ])
})

// docs/spec/shell.md, Background tabs rest
test('the reader rests behind: its page poll stops and comes back in front', async () => {
  const started = vi.spyOn(window, 'setInterval')
  const stopped = vi.spyOn(window, 'clearInterval')
  const polls = () => started.mock.calls.filter(([, ms]) => ms === 300).length
  const front = createFront(true)
  target = document.body.appendChild(document.createElement('div'))
  app = mount(EbookViewer, {
    target,
    props: { book, stateKey: 'book-front', lang: 'en', front: front.signal },
  })
  await settle()
  expect(polls()).toBe(1)
  const poll = started.mock.results[started.mock.calls.findIndex(([, ms]) => ms === 300)]!.value
  front.set(false)
  expect(stopped).toHaveBeenCalledWith(poll)
  front.set(true)
  expect(polls()).toBe(2)
  started.mockRestore()
  stopped.mockRestore()
})
