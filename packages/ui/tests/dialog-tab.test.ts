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
