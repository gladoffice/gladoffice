// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// App links (docs/spec/shell.md, Home › Links to routes)
import { afterEach, expect, it, vi } from 'vitest'
import { plainClick } from '../src/plain-click'
import { inAppClicks } from '../src/in-app-clicks'

const click = (init: Partial<MouseEvent> = {}) =>
  ({
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...init,
  }) as MouseEvent

it('a plain primary click is the only click an app link handles', () => {
  expect(plainClick(click())).toBe(true)
  // Enter on a link is a click too
  expect(plainClick(click({ detail: 0 } as Partial<MouseEvent>))).toBe(true)
  for (const modified of [
    { button: 1 },
    { button: 2 },
    { metaKey: true },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { defaultPrevented: true },
  ])
    expect(plainClick(click(modified))).toBe(false)
})

let undo: (() => void) | undefined
afterEach(() => {
  undo?.()
  undo = undefined
  document.body.replaceChildren()
})

/** a page with an in-app link, a document control, a link to another site and a new-tab link */
function page(browser = false) {
  document.body.innerHTML = `
    <a id="route" href="#/templates">Templates</a>
    <a id="card" href="#/new/doc" data-opens-document>Document</a>
    <button id="recent" data-opens-document>report.docx</button>
    <a id="other" href="https://example.com/">Elsewhere</a>
    <a id="tab" href="/about" target="_blank">About</a>`
  const plain = vi.fn()
  for (const element of document.body.children)
    element.addEventListener('click', (event) => {
      if (!plainClick(event as MouseEvent)) return
      event.preventDefault()
      plain(element.id)
    })
  undo = inAppClicks(document, () => browser)
  return plain
}
const press = (id: string, init: MouseEventInit) => {
  const target = document.getElementById(id)!
  const type = init.button === 1 ? 'auxclick' : 'click'
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

it('by default a middle click on an in-app link acts as a plain click and a middle, Ctrl or ⌘ click on a document control opens it in the app', () => {
  const plain = page()
  expect(press('route', { button: 1 }).defaultPrevented).toBe(true)
  expect(plain).toHaveBeenLastCalledWith('route')
  press('card', { button: 1 })
  expect(plain).toHaveBeenLastCalledWith('card')
  press('recent', { button: 1 })
  expect(plain).toHaveBeenLastCalledWith('recent')
  for (const modifier of [{ ctrlKey: true }, { metaKey: true }]) {
    plain.mockClear()
    expect(press('card', { button: 0, ...modifier }).defaultPrevented).toBe(true)
    expect(plain).toHaveBeenCalledExactlyOnceWith('card')
  }
  // a Ctrl click on another link, and Shift or Alt clicks, stay the browser's
  plain.mockClear()
  expect(press('route', { button: 0, ctrlKey: true }).defaultPrevented).toBe(false)
  expect(press('route', { button: 1, shiftKey: true }).defaultPrevented).toBe(false)
  expect(press('card', { button: 0, altKey: true }).defaultPrevented).toBe(false)
  expect(plain).not.toHaveBeenCalled()
})

it("with the browser setting every modified click is the browser's", () => {
  const plain = page(true)
  for (const [id, init] of [
    ['route', { button: 1 }],
    ['card', { button: 1 }],
    ['card', { button: 0, ctrlKey: true }],
    ['card', { button: 0, metaKey: true }],
  ] as const)
    expect(press(id, init).defaultPrevented, `${id} ${JSON.stringify(init)}`).toBe(false)
  expect(plain).not.toHaveBeenCalled()
})

it("links to other sites and new-tab links keep the browser's behaviour", () => {
  const plain = page()
  expect(press('other', { button: 1 }).defaultPrevented).toBe(false)
  expect(press('tab', { button: 1 }).defaultPrevented).toBe(false)
  expect(plain).not.toHaveBeenCalled()
})

it('the document says while the rule listens, so nothing clicks before it is in place', () => {
  expect(document.documentElement.hasAttribute('data-in-app-clicks')).toBe(false)
  page()
  expect(document.documentElement.hasAttribute('data-in-app-clicks')).toBe(true)
  undo?.()
  undo = undefined
  expect(document.documentElement.hasAttribute('data-in-app-clicks')).toBe(false)
})
