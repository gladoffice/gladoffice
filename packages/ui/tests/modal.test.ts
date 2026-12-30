// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { inModal, modal, onBackdrop, wholeWindow } from '../src/modal'

beforeAll(() => {
  // jsdom has <dialog> but not its modal methods
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  }
})
afterEach(() => document.body.replaceChildren())

function card(html: string): HTMLDialogElement {
  const node = document.body.appendChild(document.createElement('dialog'))
  node.tabIndex = -1
  node.innerHTML = html
  return node
}
function opener(): HTMLButtonElement {
  const button = document.body.appendChild(document.createElement('button'))
  button.focus()
  return button
}
const key = (target: Element, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

it('opens modal and focuses its first control, not the close button', () => {
  opener()
  const node = card('<button data-close>×</button><a href="#x">help</a><input aria-label="a">')
  const showModal = vi.spyOn(node, 'showModal')
  modal(node, () => {})
  expect(showModal).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(node.querySelector('a'))
})

it("says aria-modal, which the editors' window shortcuts skip", () => {
  const node = card('<button>OK</button>')
  modal(node, () => {})
  expect(node.getAttribute('aria-modal')).toBe('true')
})

it("inModal tells an event inside an open modal dialog from the editor's own", () => {
  const node = card('<button>Category</button>')
  modal(node, () => {})
  const inside = new KeyboardEvent('keydown', { bubbles: true })
  node.querySelector('button')!.dispatchEvent(inside)
  expect(inModal(inside)).toBe(true)
  const outside = new KeyboardEvent('keydown', { bubbles: true })
  opener().dispatchEvent(outside)
  expect(inModal(outside)).toBe(false)
  expect(inModal(new Event('paste'))).toBe(false)
})

it('focuses the [data-autofocus] control, or keeps a control the dialog focused itself', () => {
  const node = card('<input aria-label="a"><input aria-label="b" data-autofocus>')
  modal(node, () => {})
  expect(document.activeElement).toBe(node.querySelectorAll('input')[1])
  const other = card('<input aria-label="a"><input aria-label="b">')
  other.querySelectorAll('input')[1]!.focus()
  modal(other, () => {})
  expect(document.activeElement).toBe(other.querySelectorAll('input')[1])
})

it('Escape closes it once, also from a search field with text; not while composing or handled', () => {
  const node = card('<input type="search" aria-label="find" value="arrow">')
  const onClose = vi.fn()
  const action = modal(node, onClose)
  const field = node.querySelector('input')!
  key(field, { key: 'Escape', isComposing: true })
  const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  handled.preventDefault()
  field.dispatchEvent(handled)
  expect(onClose).not.toHaveBeenCalled()
  expect(key(field, { key: 'Escape' }).defaultPrevented).toBe(true)
  expect(onClose).toHaveBeenCalledOnce()
  action.destroy()
  expect(onClose).toHaveBeenCalledOnce()
})

it("keeps Escape and Tab from the editor's own shortcuts and wraps Tab at its edges", () => {
  const node = card('<button>a</button><button>b</button>')
  const outer = vi.fn()
  document.body.addEventListener('keydown', outer)
  modal(node, () => {})
  const [first, last] = node.querySelectorAll('button')
  last!.focus()
  expect(key(last!, { key: 'Tab' }).defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(first)
  key(first!, { key: 'Escape' })
  expect(outer).not.toHaveBeenCalled()
  key(first!, { key: 'a' })
  expect(outer).toHaveBeenCalledOnce()
  document.body.removeEventListener('keydown', outer)
})

it('keeps the focus of a control its own press turns off, until it closes', async () => {
  const node = card('<button>Delete</button><button>Done</button>')
  const action = modal(node, () => {})
  const [gone, next] = node.querySelectorAll('button')
  key(gone!, { key: 'Enter' })
  gone!.disabled = true
  await new Promise((resolve) => setTimeout(resolve))
  expect(document.activeElement).toBe(next)
  action.destroy()
  next!.focus()
  key(next!, { key: 'Enter' })
  next!.remove()
  await new Promise((resolve) => setTimeout(resolve))
  expect(document.activeElement).toBe(document.body)
})

it('cancel and a close without cancel ask to close; the latest onClose is used', () => {
  const node = card('<input aria-label="a">')
  const first = vi.fn()
  const second = vi.fn()
  const action = modal(node, first)
  const cancel = new Event('cancel', { cancelable: true })
  node.dispatchEvent(cancel)
  expect(cancel.defaultPrevented).toBe(true)
  expect(first).toHaveBeenCalledOnce()
  action.update({ onClose: second })
  node.dispatchEvent(new Event('close'))
  expect(second).toHaveBeenCalledOnce()
})

it('cancelling a file chooser inside keeps the dialog open', () => {
  const node = card('<input type="file" aria-label="picture">')
  const close = vi.fn()
  modal(node, close)
  node.querySelector('input')!.dispatchEvent(new Event('cancel', { bubbles: true }))
  expect(close).not.toHaveBeenCalled()
})

it('gives the focus back to the opener on close, unless the user moved it elsewhere', () => {
  const button = opener()
  const node = card('<input aria-label="a">')
  modal(node, () => {}).destroy()
  expect(node.open).toBe(false)
  expect(document.activeElement).toBe(button)

  const elsewhere = document.body.appendChild(document.createElement('input'))
  button.focus()
  const again = card('<input aria-label="a">')
  const action = modal(again, () => {})
  elsewhere.focus()
  action.destroy()
  expect(document.activeElement).toBe(elsewhere)

  const target = document.body.appendChild(document.createElement('button'))
  const third = card('<input aria-label="a">')
  modal(third, { onClose: () => {}, returnFocus: target }).destroy()
  expect(document.activeElement).toBe(target)
})

it("gives the focus back through refocus when given (an editor's own focus keeps its selection)", () => {
  const button = opener()
  const refocus = vi.fn((element: HTMLElement) => element.focus())
  const own = vi.spyOn(button, 'focus')
  modal(card('<input aria-label="a">'), { onClose: () => {}, refocus }).destroy()
  expect(refocus).toHaveBeenCalledExactlyOnceWith(button)
  expect(own).toHaveBeenCalledOnce()
  expect(own).toHaveBeenCalledWith()
  expect(document.activeElement).toBe(button)
})

it('tells a press on the backdrop from one on the card or its padding', () => {
  const node = card('<input aria-label="a">')
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 400, 200))
  const at = (target: Element, clientX: number, clientY: number) => {
    const event = new MouseEvent('mousedown', { clientX, clientY })
    Object.defineProperty(event, 'target', { value: target })
    return onBackdrop(node, event)
  }
  expect(at(node, 20, 20)).toBe(true)
  expect(at(node, 105, 105)).toBe(false)
  expect(at(node.querySelector('input')!, 20, 20)).toBe(false)
})

it('marks the frame of a whole-window dialog while it shows, so the page around it dims', () => {
  const frame = document.body.appendChild(document.createElement('iframe'))
  const inner = frame.contentDocument!
  const node = inner.body.appendChild(inner.createElement('dialog'))
  const press = () => {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    return event.defaultPrevented
  }
  const action = wholeWindow(node)
  expect(frame.hasAttribute('data-editor-modal')).toBe(true)
  // a press on the dimmed page keeps the focus in the dialog
  expect(press()).toBe(true)
  action.destroy()
  expect(frame.hasAttribute('data-editor-modal')).toBe(false)
  expect(press()).toBe(false)
})

it('marks nothing for a whole-window dialog in the page itself', () => {
  const node = card('<input aria-label="a">')
  wholeWindow(node).destroy()
  expect(document.querySelector('[data-editor-modal]')).toBeNull()
})
