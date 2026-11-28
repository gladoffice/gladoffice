// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { listenForShapeDraw } from '../src/shape-clip'

it('uses the press point for a three-pixel click and removes the capture listeners', () => {
  const host = document.createElement('div')
  const preview = vi.fn()
  const finish = vi.fn()
  const stop = listenForShapeDraw(host, window, { preview, finish, cancel: vi.fn() })
  try {
    host.dispatchEvent(new MouseEvent('mousedown', { clientX: 20, clientY: 10 }))
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 20, clientY: 13 }))
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 20, clientY: 13 }))
    expect(preview).not.toHaveBeenCalled()
    expect(finish).toHaveBeenCalledExactlyOnceWith({ x: 20, y: 10, w: 0, h: 0 }, true)
  } finally {
    stop()
  }
  host.dispatchEvent(new MouseEvent('mousedown'))
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 100 }))
  expect(finish).toHaveBeenCalledTimes(1)
})
