// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installScreenTips } from '../src/screentip'
import './setup-popover'

let uninstall: () => void
let button: HTMLButtonElement

beforeEach(() => {
  vi.useFakeTimers()
  uninstall = installScreenTips()
  button = document.createElement('button')
  button.setAttribute('data-tip', 'Bold')
  button.setAttribute('data-tip-kbd', 'Ctrl+B')
  document.body.appendChild(button)
})

afterEach(() => {
  uninstall()
  button.remove()
  vi.useRealTimers()
})

const tip = () => document.querySelector<HTMLElement>('.ui-screentip')

describe('screentip keyboard and ARIA', () => {
  it('a tap shows none: the focus it leaves would put the tip over the menu it opened', () => {
    const touch = (type: string) =>
      button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch' }))
    for (const type of ['pointerover', 'pointerdown', 'pointerup', 'pointerout']) touch(type)
    button.focus()
    vi.advanceTimersByTime(1000)
    expect(tip()?.style.visibility ?? 'hidden').toBe('hidden')
  })

  it('shows on focus and links the anchor through aria-describedby', () => {
    button.focus()
    vi.advanceTimersByTime(500)
    expect(tip()?.style.visibility).toBe('visible')
    expect(tip()?.getAttribute('role')).toBe('tooltip')
    expect(button.getAttribute('aria-describedby')).toBe(tip()!.id)
    expect(tip()!.id).not.toBe('')
  })

  it('hides on Escape and drops the association', () => {
    button.focus()
    vi.advanceTimersByTime(500)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(tip()?.style.visibility).toBe('hidden')
    expect(button.hasAttribute('aria-describedby')).toBe(false)
  })

  it('hides on blur', () => {
    button.focus()
    vi.advanceTimersByTime(500)
    button.blur()
    expect(tip()?.style.visibility).toBe('hidden')
    expect(button.hasAttribute('aria-describedby')).toBe(false)
  })

  it('a tip whose text is still loading shows once its text arrives, while the pointer stays', async () => {
    // the Docs right-click Synonyms: its tooltip comes with the AI mark (ai.md, The AI mark)
    button.setAttribute('data-tip', '')
    button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(500)
    expect(tip()?.style.visibility ?? 'hidden').toBe('hidden')
    button.setAttribute('data-tip', 'Uses your AI provider')
    await vi.advanceTimersByTimeAsync(0)
    expect(tip()?.style.visibility).toBe('visible')
    expect(tip()?.textContent).toContain('Uses your AI provider')
    // a tip that empties while shown hides
    button.setAttribute('data-tip', '')
    await vi.advanceTimersByTimeAsync(0)
    expect(tip()?.style.visibility).toBe('hidden')
  })

  it('a loading tip the pointer left never shows', async () => {
    button.setAttribute('data-tip', '')
    button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(500)
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    button.setAttribute('data-tip', 'Uses your AI provider')
    await vi.advanceTimersByTimeAsync(0)
    expect(tip()?.style.visibility ?? 'hidden').toBe('hidden')
  })

  it('shows in the top layer, above a modal dialog', () => {
    const shown = vi.spyOn(HTMLElement.prototype, 'showPopover')
    const hidden = vi.spyOn(HTMLElement.prototype, 'hidePopover')
    button.focus()
    vi.advanceTimersByTime(500)
    expect(tip()?.getAttribute('popover')).toBe('manual')
    expect(shown.mock.contexts).toEqual([tip()])
    // hidden again, so the next show is above a dialog opened since
    button.blur()
    expect(hidden.mock.contexts).toEqual([tip()])
    shown.mockRestore()
    hidden.mockRestore()
  })

  it('still shows on hover', () => {
    button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
    vi.advanceTimersByTime(500)
    expect(tip()?.style.visibility).toBe('visible')
    expect(button.getAttribute('aria-describedby')).toBe(tip()!.id)
  })
})
