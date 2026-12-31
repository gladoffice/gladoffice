// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it } from 'vitest'
import { wrapTab } from '../src/dialog-tab'

afterEach(() => document.body.replaceChildren())

function dialog(html: string): HTMLElement {
  const node = document.body.appendChild(document.createElement('dialog'))
  node.setAttribute('open', '')
  node.tabIndex = -1
  node.innerHTML = html
  return node
}

const tab = (shiftKey = false) =>
  new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true })

it('Tab wraps at the edges of a modal dialog in an editor frame instead of leaving the frame', () => {
  const node = dialog('<input aria-label="a"><button disabled>x</button><button>ok</button>')
  const [first, , last] = [...node.querySelectorAll<HTMLElement>('input, button')]
  last!.focus()
  let event = tab()
  wrapTab(node, event)
  expect(event.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(first)
  event = tab(true)
  wrapTab(node, event)
  expect(document.activeElement).toBe(last)
  // between the edges the browser moves focus
  first!.focus()
  event = tab()
  wrapTab(node, event)
  expect(event.defaultPrevented).toBe(false)
  // Shift+Tab from the dialog itself goes to its last control
  node.focus()
  event = tab(true)
  wrapTab(node, event)
  expect(document.activeElement).toBe(last)
  // from the page behind, it comes in at either end
  last!.blur()
  wrapTab(node, tab())
  expect(document.activeElement).toBe(first)
  first!.blur()
  wrapTab(node, tab(true))
  expect(document.activeElement).toBe(last)
})

it('controls Tab does not stop on are no edge: hidden ones and the unpicked radios', () => {
  const node = dialog(
    '<button>a</button><button class="gone">b</button><input type="radio" name="r" checked><input type="radio" name="r"><button class="gone">c</button>',
  )
  // jsdom lays nothing out: the hidden ones say so themselves
  for (const el of node.querySelectorAll<HTMLElement>('.gone')) el.checkVisibility = () => false
  const [first] = [...node.querySelectorAll<HTMLElement>('button')]
  const picked = node.querySelector<HTMLElement>('input[checked]')!
  picked.focus()
  wrapTab(node, tab())
  expect(document.activeElement).toBe(first)
  wrapTab(node, tab(true))
  expect(document.activeElement).toBe(picked)
})

it('Tab that leaves a dialog from a text field before its buttons comes back to its other end', async () => {
  const outside = document.body.appendChild(document.createElement('input'))
  const node = dialog('<button>close</button><input aria-label="a"><button>ok</button>')
  const [first, field, last] = [...node.querySelectorAll<HTMLElement>('input, button')]
  const settle = () => new Promise((resolve) => setTimeout(resolve))
  // Safari, which tabs only between text fields, moves on to a field outside
  field!.focus()
  const event = tab()
  wrapTab(node, event)
  expect(event.defaultPrevented).toBe(false)
  outside.focus()
  await settle()
  expect(document.activeElement).toBe(first)
  field!.focus()
  wrapTab(node, tab(true))
  outside.focus()
  await settle()
  expect(document.activeElement).toBe(last)
  // a move inside the dialog stays where the browser put it, and a later blur is not a Tab's
  field!.focus()
  wrapTab(node, tab())
  last!.focus()
  await settle()
  expect(document.activeElement).toBe(last)
  outside.focus()
  await settle()
  expect(document.activeElement).toBe(outside)
})

it('Tab into a frame inside the dialog stays in the frame', async () => {
  const node = dialog('<button>close</button><iframe></iframe><button>ok</button>')
  const [first] = [...node.querySelectorAll('button')]
  const frame = node.querySelector('iframe')!
  first!.focus()
  wrapTab(node, tab())
  // a browser names no target for a focus that goes into a frame's page
  first!.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
  frame.focus()
  await new Promise((resolve) => setTimeout(resolve))
  expect(document.activeElement).toBe(frame)
})

it('Tab stays put in a dialog with no control and ignores other keys', () => {
  const node = dialog('<p>text</p>')
  node.focus()
  const event = tab()
  wrapTab(node, event)
  expect(event.defaultPrevented).toBe(true)
  const other = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })
  wrapTab(node, other)
  expect(other.defaultPrevented).toBe(false)
})
