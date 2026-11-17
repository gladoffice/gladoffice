// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { focusWithoutRing, installFocusGuard } from '../src/focus-guard'

let uninstall: (() => void) | undefined
afterEach(() => {
  uninstall?.()
  vi.useRealTimers()
  document.body.replaceChildren()
})

function setup(focused: boolean) {
  const input = document.body.appendChild(document.createElement('input'))
  const state = { focused }
  const guard = installFocusGuard(window, () => state.focused)
  uninstall = guard.uninstall
  return { input, state, guard }
}

describe('an editor frame never takes focus from the shell on its own', () => {
  it('ignores a programmatic focus while the frame does not have focus', () => {
    const { input } = setup(false)
    input.focus()
    expect(document.activeElement).not.toBe(input)
  })

  it('lets the editor move focus while the frame has it', () => {
    const { input } = setup(true)
    input.focus()
    expect(document.activeElement).toBe(input)
  })

  it('a press in the frame allows focus during that press only', () => {
    vi.useFakeTimers()
    const { input } = setup(false)
    input.addEventListener('pointerdown', () => input.focus())
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(document.activeElement).toBe(input)
    input.blur()
    // A library refocusing a moment later (Univer after a ribbon press) is refused.
    vi.advanceTimersByTime(150)
    input.focus()
    expect(document.activeElement).not.toBe(input)
  })

  it("the shell handing focus over allows the editor's own focus call, and only that", () => {
    vi.useFakeTimers()
    const { input, guard } = setup(false)
    guard.handOver(() => input.focus())
    expect(document.activeElement).toBe(input)
    input.blur()
    vi.advanceTimersByTime(150)
    input.focus()
    expect(document.activeElement).not.toBe(input)
  })
})

describe('a focus handed over shows no focus ring (docs/spec/shell.md, Focus)', () => {
  it('a focus handed over shows no focus ring', () => {
    const native = vi.spyOn(HTMLElement.prototype, 'focus')
    const { input, guard } = setup(false)
    guard.handOver(() => input.focus({ preventScroll: true }))
    expect(document.activeElement).toBe(input)
    expect(native).toHaveBeenLastCalledWith({ preventScroll: true, focusVisible: false })
    guard.uninstall()
    uninstall = undefined
    native.mockRestore()
  })

  it('a focus handed over to an editor in the page shows no focus ring', () => {
    const native = vi.spyOn(HTMLElement.prototype, 'focus')
    const input = document.body.appendChild(document.createElement('input'))
    focusWithoutRing(window, () => input.focus())
    expect(document.activeElement).toBe(input)
    expect(native).toHaveBeenLastCalledWith({ focusVisible: false })
    // only the hand-over: a later focus keeps the browser's own choice
    input.blur()
    input.focus()
    expect(native).toHaveBeenLastCalledWith()
    native.mockRestore()
  })
})
