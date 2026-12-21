// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { escapeIsInner, onPressOutside } from '../src/popover-dismiss'

const press = (target: EventTarget, type = 'pointerdown'): void => {
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, composed: true, cancelable: true }))
}

function popover(): { panel: HTMLElement; item: HTMLElement; outside: HTMLElement } {
  const panel = document.createElement('div')
  const item = document.createElement('button')
  panel.append(item)
  const outside = document.createElement('div')
  document.body.append(panel, outside)
  return { panel, item, outside }
}

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
})

describe('onPressOutside', () => {
  it('a press inside keeps it open and a press outside closes it', () => {
    const { panel, item, outside } = popover()
    const close = vi.fn()
    const off = onPressOutside(() => panel, close)
    press(item)
    press(panel)
    expect(close).not.toHaveBeenCalled()
    press(outside)
    expect(close).toHaveBeenCalledTimes(1)
    expect(close.mock.calls[0][0]).toBeInstanceOf(Event)
    off()
  })

  it('a press in a nested popover rendered elsewhere keeps the parent open', () => {
    const { panel, item, outside } = popover()
    const trigger = document.createElement('button')
    const nested = document.createElement('div')
    nested.className = 'nested-pop'
    const nestedItem = document.createElement('button')
    nested.append(nestedItem)
    document.body.append(trigger, nested)
    const closeParent = vi.fn()
    const closeNested = vi.fn()
    const offParent = onPressOutside(() => [panel, trigger, null], closeParent, {
      selector: '.nested-pop',
    })
    const offNested = onPressOutside(() => nested, closeNested)
    press(nestedItem)
    press(trigger)
    expect(closeParent).not.toHaveBeenCalled()
    // a press back in the parent closes only the nested one
    press(item)
    expect(closeParent).not.toHaveBeenCalled()
    expect(closeNested).toHaveBeenCalledTimes(2)
    press(outside)
    expect(closeParent).toHaveBeenCalledTimes(1)
    offParent()
    offNested()
  })

  it('a press inside a shadow root in it keeps it open', () => {
    const { panel, outside } = popover()
    const host = document.createElement('div')
    panel.append(host)
    const shadow = host.attachShadow({ mode: 'open' })
    const inner = document.createElement('button')
    shadow.append(inner)
    // and the popover itself inside another component's shadow root
    const outerHost = document.createElement('div')
    document.body.append(outerHost)
    const outerShadow = outerHost.attachShadow({ mode: 'open' })
    const shadowPanel = document.createElement('div')
    const shadowItem = document.createElement('button')
    shadowPanel.append(shadowItem)
    outerShadow.append(shadowPanel)
    const close = vi.fn()
    const closeShadowPanel = vi.fn()
    const off = onPressOutside(() => panel, close)
    const offShadow = onPressOutside(() => shadowPanel, closeShadowPanel)
    press(inner)
    press(shadowItem)
    expect(close).toHaveBeenCalledTimes(1)
    expect(closeShadowPanel).toHaveBeenCalledTimes(1)
    press(outside)
    expect(close).toHaveBeenCalledTimes(2)
    expect(closeShadowPanel).toHaveBeenCalledTimes(2)
    off()
    offShadow()
  })

  it('a press on a target an earlier handler removed still counts as inside', () => {
    const { panel, item } = popover()
    item.addEventListener('mousedown', () => item.remove())
    const close = vi.fn()
    const off = onPressOutside(() => panel, close, { event: 'mousedown', capture: false })
    press(item, 'mousedown')
    expect(close).not.toHaveBeenCalled()
    off()
  })

  it('a drag that starts inside and ends outside keeps it open', () => {
    const { panel, item, outside } = popover()
    const close = vi.fn()
    const off = onPressOutside(() => panel, close)
    press(item)
    outside.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    outside.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }))
    // the click of a drag goes to the common ancestor, outside the panel
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(close).not.toHaveBeenCalled()
    off()
  })

  it('a press in an iframe closes it through window blur', () => {
    const { panel } = popover()
    const frame = document.createElement('iframe')
    panel.append(frame)
    const close = vi.fn()
    const closeNoBlur = vi.fn()
    const off = onPressOutside(() => panel, close, { blur: true })
    const offNoBlur = onPressOutside(() => panel, closeNoBlur)
    // a press inside the frame reaches the frame's own window, never this one
    press(frame.contentDocument!.body)
    expect(close).not.toHaveBeenCalled()
    // the focus moving into the frame blurs this window
    window.dispatchEvent(new FocusEvent('blur'))
    expect(close).toHaveBeenCalledTimes(1)
    expect(closeNoBlur).not.toHaveBeenCalled()
    off()
    offNoBlur()
  })

  it("a popover inside an iframe listens to the iframe's document", () => {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const inner = frame.contentDocument!
    const panel = inner.createElement('div')
    const item = inner.createElement('button')
    panel.append(item)
    const away = inner.createElement('div')
    inner.body.append(panel, away)
    const close = vi.fn()
    const off = onPressOutside(() => panel, close, {
      doc: inner,
      event: 'mousedown',
      blur: true,
      selector: '.nested-pop',
    })
    const nested = inner.createElement('div')
    nested.className = 'nested-pop'
    inner.body.append(nested)
    press(item, 'mousedown')
    press(nested, 'mousedown')
    // a press in the outer page never reaches the frame's document
    press(document.body, 'mousedown')
    expect(close).not.toHaveBeenCalled()
    press(away, 'mousedown')
    expect(close).toHaveBeenCalledTimes(1)
    frame.contentWindow!.dispatchEvent(new FocusEvent('blur'))
    expect(close).toHaveBeenCalledTimes(2)
    off()
    press(away, 'mousedown')
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('a deferred one ignores the press that opened it', () => {
    vi.useFakeTimers()
    const { outside } = popover()
    const close = vi.fn()
    let off = (): void => {}
    // opened by a press handler, as a menu button does
    outside.addEventListener('pointerdown', () => {
      off = onPressOutside(() => null, close, { defer: true, capture: false })
    })
    press(outside)
    expect(close).not.toHaveBeenCalled()
    vi.runAllTimers()
    press(document.body)
    expect(close).toHaveBeenCalledTimes(1)
    off()
    // a teardown before the timer fires never listens
    const late = vi.fn()
    onPressOutside(() => null, late, { defer: true })()
    vi.runAllTimers()
    press(document.body)
    expect(late).not.toHaveBeenCalled()
  })

  it('mousedown and both listen to those events', () => {
    const { panel, outside } = popover()
    const onMouse = vi.fn()
    const onBoth = vi.fn()
    const offMouse = onPressOutside(() => panel, onMouse, { event: 'mousedown' })
    const offBoth = onPressOutside(() => panel, onBoth, { event: 'both' })
    press(outside, 'pointerdown')
    expect(onMouse).not.toHaveBeenCalled()
    expect(onBoth).toHaveBeenCalledTimes(1)
    press(outside, 'mousedown')
    expect(onMouse).toHaveBeenCalledTimes(1)
    expect(onBoth).toHaveBeenCalledTimes(2)
    offMouse()
    offBoth()
  })

  it('Escape closes it only with escape on, and stops there', () => {
    const { panel, item } = popover()
    const plain = vi.fn()
    const withEscape = vi.fn()
    const below = vi.fn()
    document.addEventListener('keydown', below)
    const offPlain = onPressOutside(() => panel, plain)
    const offEscape = onPressOutside(() => panel, withEscape, { escape: true })
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    expect(withEscape).not.toHaveBeenCalled()
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(withEscape).toHaveBeenCalledTimes(1)
    expect(plain).not.toHaveBeenCalled()
    expect(below).toHaveBeenCalledTimes(1)
    // while composing text too, as its callers did (Caption style closes with its font picker)
    item.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }),
    )
    expect(withEscape).toHaveBeenCalledTimes(2)
    expect(below).toHaveBeenCalledTimes(1)
    offPlain()
    offEscape()
    document.removeEventListener('keydown', below)
  })

  it("Escape in an open Select's list is the list's: the popover stays, a closed one closes", () => {
    const { panel } = popover()
    panel.insertAdjacentHTML(
      'beforeend',
      '<div class="menu-select"><button role="combobox" aria-haspopup="listbox" aria-expanded="true">Pear</button><div role="listbox"><button role="option">Plum</button></div></div>' +
        '<input role="combobox" aria-expanded="true" aria-controls="fonts">',
    )
    const [trigger, search] = panel.querySelectorAll<HTMLElement>('[role="combobox"]')
    const row = panel.querySelector<HTMLElement>('[role="option"]')!
    const escape = (on: HTMLElement) =>
      on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    const close = vi.fn()
    const off = onPressOutside(() => panel, close, { escape: true })
    escape(row)
    escape(trigger!)
    expect(close).not.toHaveBeenCalled()
    // once the list is closed, an expanded combobox of another kind (a font picker's search
    // box) is not a Select: its Escape closes the popover, as the closed trigger's does
    trigger!.setAttribute('aria-expanded', 'false')
    escape(search!)
    expect(close).toHaveBeenCalledTimes(1)
    escape(trigger!)
    expect(close).toHaveBeenCalledTimes(2)
    expect(escapeIsInner(new KeyboardEvent('keydown'))).toBe(false)
    off()
  })

  it('an open Select elsewhere in the document holds Escape too: WebKit leaves the focus out', () => {
    const { panel, item } = popover()
    panel.insertAdjacentHTML(
      'beforeend',
      '<div class="menu-select"><button role="combobox" aria-haspopup="listbox" aria-expanded="true">Pear</button><div role="listbox"></div></div>',
    )
    const close = vi.fn()
    const off = onPressOutside(() => panel, close, { escape: true })
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(close).not.toHaveBeenCalled()
    panel.querySelector('[role="combobox"]')!.setAttribute('aria-expanded', 'false')
    item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(close).toHaveBeenCalledTimes(1)
    off()
  })

  it('the teardown removes every listener', () => {
    const { panel, outside } = popover()
    const close = vi.fn()
    const off = onPressOutside(() => panel, close, { event: 'both', escape: true, blur: true })
    off()
    off()
    press(outside)
    press(outside, 'mousedown')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    window.dispatchEvent(new FocusEvent('blur'))
    expect(close).not.toHaveBeenCalled()
  })
})
