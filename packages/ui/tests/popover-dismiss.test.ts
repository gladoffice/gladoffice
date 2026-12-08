// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest'
import { dismissPopover, installPopoverDismiss } from '../src/popover-dismiss'

describe('dismissPopover', () => {
  it('a window Escape closes only the last popover opened (a folded group and its menu, WebKit)', () => {
    const escape = () =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    const group = vi.fn()
    const menu = vi.fn()
    const offGroup = dismissPopover(group, () => [])
    const offMenu = dismissPopover(menu, () => [])
    escape()
    expect(menu).toHaveBeenCalledTimes(1)
    expect(group).not.toHaveBeenCalled()
    offMenu()
    escape()
    expect(group).toHaveBeenCalledTimes(1)
    offGroup()
  })
})

describe('installPopoverDismiss', () => {
  it('keeps the open class while another popover is open when one teardown runs twice', () => {
    const first = installPopoverDismiss(() => {})
    const second = installPopoverDismiss(() => {})
    expect(document.documentElement.classList.contains('gladoffice-popover-open')).toBe(true)
    first()
    first()
    expect(document.documentElement.classList.contains('gladoffice-popover-open')).toBe(true)
    second()
    expect(document.documentElement.classList.contains('gladoffice-popover-open')).toBe(false)
  })
})
