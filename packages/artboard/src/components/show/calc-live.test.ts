// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Number inputs and calculated results in the show (docs/spec/editors/presentation.md,
// Interactive slides).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadCalc } from '../../calc/load'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument, TextElement } from '../../types'
import { createDocument, createFormControl, createPage, createText } from '../../utils/factory'
import PresentMode from '../dialogs/PresentMode.svelte'
import PresenterView from '../dialogs/PresenterView.svelte'
import { ui } from '../uiState.svelte'

vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({
    muted: false,
    play: () => undefined,
    prepare: () => undefined,
    close: () => undefined,
  }),
}))

const result = (id: string, formula: string, text: string): TextElement =>
  createText({ id, text, calc: { formula, decimals: 2, prefix: '$', suffix: '' } })

/** slide 1: price and qty and their total; slide 2: a summary that uses them */
function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 1280, height: 720 }), kind: 'deck' as const }
  const first = createPage()
  first.elements.push(
    createFormControl('number', { id: 'price', fieldName: 'price', value: '10', min: 0, max: 100 }),
    createFormControl('number', { id: 'qty', fieldName: 'qty', value: '2', step: 1 }),
    result('total', 'price * qty', '$20.00'),
  )
  const second = createPage()
  second.elements.push(result('summary', 'price * qty * 2', '$40.00'))
  doc.pages = [first, second]
  return doc
}

const field = (root: ParentNode, id: string) =>
  root.querySelector<HTMLInputElement>(`[data-el-id="${id}"] input`)!
const shown = (root: ParentNode, id: string) =>
  root.querySelector(`[data-el-id="${id}"]`)?.textContent?.trim()
const type = (input: HTMLInputElement, text: string) => {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const keyOn = (target: EventTarget, key: string, repeat = false) => {
  const e = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  flushSync()
  return e
}

const keyUp = (target: EventTarget, key: string) => {
  target.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }))
  flushSync()
}
/** the browser enters or leaves full screen */
const fullScreen = (on: boolean) => {
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => (on ? document.body : null),
  })
  // jsdom has no full screen; the show leaves it when it ends
  Object.defineProperty(document, 'exitFullscreen', {
    configurable: true,
    value: () => Promise.resolve(),
  })
  document.dispatchEvent(new Event('fullscreenchange'))
  flushSync()
}
/** a browser with the Keyboard Lock API (granted, or refused) */
const keyboardLock = (grant = true) => {
  const kb = {
    lock: vi.fn(() => (grant ? Promise.resolve() : Promise.reject(new Error('refused')))),
    unlock: vi.fn(),
  }
  Object.defineProperty(navigator, 'keyboard', { configurable: true, value: kb })
  return kb
}

const present = () => {
  ui.presenting = true
  const app = mount(PresentMode, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
  return app
}

beforeAll(async () => {
  await loadCalc()
})
beforeEach(() => {
  editor.loadDoc(deck())
  editor.setPageIndex(0)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ui.presenting = false
  ui.presenter = false
  document.body.replaceChildren()
  delete (document as { fullscreenElement?: unknown }).fullscreenElement
  delete (document as { exitFullscreen?: unknown }).exitFullscreen
  delete (navigator as { keyboard?: unknown }).keyboard
})

describe('interactive slides in the show', () => {
  it('in the show an input takes typing and its results update at once', () => {
    const app = present()
    const price = field(document, 'price')
    expect(price.disabled).toBe(false)
    expect(price.closest('[inert]')).toBeNull()
    expect(price.type).toBe('number')
    expect(price.min).toBe('0')
    expect(price.max).toBe('100')
    expect(price.value).toBe('10')
    expect(shown(document, 'total')).toBe('$20.00')
    type(price, '12.5')
    expect(shown(document, 'total')).toBe('$25.00')
    // clamped to the input's max in the calculation
    type(price, '500')
    expect(shown(document, 'total')).toBe('$200.00')
    // the values carry to the next slide
    keyOn(document.body, 'ArrowRight')
    expect(shown(document, 'summary')).toBe('$400.00')
    void unmount(app)
  })

  it('values start at the defaults when a show starts', () => {
    let app = present()
    type(field(document, 'qty'), '5')
    expect(shown(document, 'total')).toBe('$50.00')
    void unmount(app)
    document.body.replaceChildren()
    app = present()
    expect(field(document, 'qty').value).toBe('2')
    expect(shown(document, 'total')).toBe('$20.00')
    void unmount(app)
  })

  it('show keys do not fire while an input has the focus', () => {
    const app = present()
    const qty = field(document, 'qty')
    qty.focus()
    for (const k of ['ArrowRight', ' ', 'PageDown', 'End', 'b', 'w', '2', 'Enter']) {
      const e = keyOn(qty, k)
      expect(e.defaultPrevented).toBe(false)
    }
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    expect(field(document, 'qty')).not.toBeNull()
    // Escape leaves the input; the next one ends the show
    keyOn(qty, 'Escape')
    expect(document.activeElement).not.toBe(qty)
    expect(ui.presenting).toBe(true)
    keyOn(document.body, 'Escape')
    expect(ui.presenting).toBe(false)
    void unmount(app)
  })

  it('leaving full screen while an input has the focus keeps the show', () => {
    const app = present()
    const qty = field(document, 'qty')
    qty.focus()
    expect(document.activeElement).toBe(qty)
    // the browser takes Escape in full screen: it leaves full screen, the page sees no key
    document.dispatchEvent(new Event('fullscreenchange'))
    flushSync()
    expect(ui.presenting).toBe(true)
    expect(document.activeElement).not.toBe(qty)
    // the next Escape (now in the window) ends the show
    keyOn(document.body, 'Escape')
    expect(ui.presenting).toBe(false)
    void unmount(app)
  })

  it('with Keyboard Lock a short Escape in an input keeps full screen and the next one ends the show', async () => {
    const kb = keyboardLock()
    const app = present()
    fullScreen(true)
    expect(kb.lock).toHaveBeenCalledWith(['Escape'])
    await Promise.resolve()
    const qty = field(document, 'qty')
    qty.focus()
    // the page sees the key: it only leaves the input
    keyOn(qty, 'Escape')
    keyUp(document.body, 'Escape')
    expect(document.activeElement).not.toBe(qty)
    expect(ui.presenting).toBe(true)
    // a short press with no input focused ends the show on its release
    keyOn(document.body, 'Escape')
    expect(ui.presenting).toBe(true)
    keyUp(document.body, 'Escape')
    expect(ui.presenting).toBe(false)
    void unmount(app)
    expect(kb.unlock).toHaveBeenCalled()
  })

  it('with Keyboard Lock holding Escape leaves full screen and keeps the show', async () => {
    keyboardLock()
    const app = present()
    fullScreen(true)
    await Promise.resolve()
    keyOn(document.body, 'Escape')
    keyOn(document.body, 'Escape', true)
    // the browser leaves full screen while the key is held
    fullScreen(false)
    keyUp(document.body, 'Escape')
    expect(ui.presenting).toBe(true)
    // in the window the lock is gone: the next Escape ends the show at once
    keyOn(document.body, 'Escape')
    expect(ui.presenting).toBe(false)
    void unmount(app)
  })

  it('the show unlocks Escape when it ends', async () => {
    const kb = keyboardLock()
    const app = present()
    fullScreen(true)
    await Promise.resolve()
    void unmount(app)
    flushSync()
    expect(kb.unlock).toHaveBeenCalled()
  })

  it('a refused Keyboard Lock keeps the window behaviour', async () => {
    keyboardLock(false)
    const app = present()
    fullScreen(true)
    await Promise.resolve()
    await Promise.resolve()
    const qty = field(document, 'qty')
    qty.focus()
    // the browser keeps Escape: full screen ends, the input loses the focus
    fullScreen(false)
    expect(ui.presenting).toBe(true)
    expect(document.activeElement).not.toBe(qty)
    keyOn(document.body, 'Escape')
    expect(ui.presenting).toBe(false)
    void unmount(app)
  })

  it('a click on an input does not advance the slide', () => {
    const app = present()
    const qty = field(document, 'qty')
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000)
    qty.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 900 }))
    qty.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 900 }))
    flushSync()
    // the label around it counts too
    qty.closest('label')!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 900 }))
    flushSync()
    expect(field(document, 'qty')).not.toBeNull()
    expect(document.querySelector('[data-el-id="summary"]')).toBeNull()
    void unmount(app)
  })

  it('the presenter view and the audience window share the typed values', async () => {
    // the presenter's window: a frame's window, as `window.open` would give
    const frame = document.body.appendChild(document.createElement('iframe'))
    const win = frame.contentWindow!
    Object.assign(win, { close: () => undefined })
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(window, 'open').mockReturnValue(win)
    ui.presenter = true
    const app = mount(PresenterView, {
      target: document.body.appendChild(document.createElement('div')),
    })
    flushSync()
    await Promise.resolve()
    await Promise.resolve()
    flushSync()
    const mine = win.document.querySelector('[data-presenter-slide]')!
    const next = win.document.querySelector('[data-next-slide]')!
    const audience = document.querySelector('[data-audience-slide]')!
    type(field(mine, 'price'), '3')
    expect(shown(mine, 'total')).toBe('$6.00')
    expect(field(audience, 'price').value).toBe('3')
    expect(shown(audience, 'total')).toBe('$6.00')
    // the next-slide preview uses the same values
    expect(shown(next, 'summary')).toBe('$12.00')
    // typing on the audience page updates the presenter's
    type(field(audience, 'qty'), '4')
    expect(field(mine, 'qty').value).toBe('4')
    expect(shown(mine, 'total')).toBe('$12.00')
    expect(shown(next, 'summary')).toBe('$24.00')
    // the show's keys skip an input on the audience page and in the presenter's window
    keyOn(field(audience, 'qty'), 'ArrowRight')
    keyOn(field(mine, 'qty'), 'ArrowRight')
    expect(audience.getAttribute('data-index')).toBe('0')
    void unmount(app)
  })
})
