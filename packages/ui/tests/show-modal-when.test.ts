// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest'
import { showModalWhen } from '../src/show-modal'

// jsdom has no modal dialogs: showModal and close only flip `open`
function dialog(): HTMLDialogElement {
  const node = document.createElement('dialog')
  node.showModal = vi.fn(() => node.setAttribute('open', ''))
  node.close = vi.fn(() => node.removeAttribute('open'))
  return node
}

describe('showModalWhen', () => {
  it('a wanted dialog opens once with its cancel answer', () => {
    const node = dialog()
    node.returnValue = 'save'
    expect(showModalWhen(node, { name: 'a' }, { cancel: 'cancel' })).toBe(true)
    expect(node.showModal).toHaveBeenCalledTimes(1)
    expect(node.returnValue).toBe('cancel')
    expect(showModalWhen(undefined, true)).toBe(false)
    expect(showModalWhen(node, false)).toBe(false)
  })

  it('an open dialog is left alone', () => {
    const node = dialog()
    showModalWhen(node, true)
    node.returnValue = 'save'
    expect(showModalWhen(node, true, { cancel: 'cancel' })).toBe(false)
    expect(node.showModal).toHaveBeenCalledTimes(1)
    expect(node.returnValue).toBe('save')
  })

  it('a dialog no longer wanted closes only with close', () => {
    const node = dialog()
    showModalWhen(node, true)
    showModalWhen(node, undefined)
    expect(node.open).toBe(true)
    showModalWhen(node, null, { close: true })
    expect(node.close).toHaveBeenCalledTimes(1)
    expect(node.open).toBe(false)
    showModalWhen(node, 0, { close: true })
    expect(node.close).toHaveBeenCalledTimes(1)
  })
})
