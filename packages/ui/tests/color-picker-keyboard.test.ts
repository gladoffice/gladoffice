// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// @vitest-environment jsdom
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ColorPicker from '../src/svelte/ColorPicker.svelte'

const labels = { themeColors: 'Theme Colors', standardColors: 'Standard Colors' }
let app: ReturnType<typeof mount> | null = null

function render(value: string | null, extra: Record<string, unknown> = {}): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'))
  app = mount(ColorPicker, { target, props: { value, ...labels, onPick: vi.fn(), ...extra } })
  flushSync()
  return target
}

afterEach(() => {
  if (app) void unmount(app)
  app = null
  document.body.innerHTML = ''
})

// More Colors loads its square on first use
const shown = (c: HTMLElement, selector: string) =>
  vi.waitFor(() => {
    flushSync()
    expect(c.querySelector(selector)).not.toBeNull()
  })
const swatches = (c: HTMLElement) => [...c.querySelectorAll<HTMLButtonElement>('.gcp-swatch')]
const press = (el: HTMLElement, key: string) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}

describe('ColorPicker keyboard grid', () => {
  it('exposes grid semantics and marks the current colour selected', () => {
    const c = render('#FF0000')
    expect(c.querySelectorAll('[role="grid"]').length).toBeGreaterThan(0)
    const all = swatches(c)
    expect(all.every((b) => b.getAttribute('role') === 'gridcell')).toBe(true)
    const selected = all.filter((b) => b.getAttribute('aria-selected') === 'true')
    expect(selected.map((b) => b.getAttribute('aria-label'))).toEqual(['Red'])
    expect(all.filter((b) => b.tabIndex === 0)).toEqual(selected)
  })

  it('roves focus with arrow keys and keeps a single tab stop', () => {
    const c = render(null)
    const all = swatches(c)
    expect(all.filter((b) => b.tabIndex === 0)).toEqual([all[0]])
    all[0]!.focus()
    press(all[0]!, 'ArrowRight')
    expect(document.activeElement).toBe(all[1])
    press(all[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(all[11])
    expect(all.filter((b) => b.tabIndex === 0)).toEqual([all[11]])
    press(all[11]!, 'End')
    expect(document.activeElement).toBe(all[19])
    press(all[19]!, 'ArrowRight')
    expect(document.activeElement).toBe(all[20])
  })

  it('the arrows follow the mirrored grid right to left', () => {
    const c = render(null)
    c.style.direction = 'rtl'
    const all = swatches(c)
    for (const swatch of all) swatch.style.direction = 'rtl' // jsdom inherits no direction
    all[0]!.focus()
    press(all[0]!, 'ArrowLeft')
    expect(document.activeElement).toBe(all[1])
    press(all[1]!, 'ArrowDown')
    press(all[11]!, 'ArrowRight')
    expect(document.activeElement).toBe(all[10])
  })

  it('a swatch picks #RRGGBB and the automatic entry null', () => {
    const onPick = vi.fn()
    const c = render('#ff0000', { onPick, auto: 'Automatic' })
    swatches(c)[0]!.click()
    expect(onPick).toHaveBeenLastCalledWith('#FFFFFF')
    c.querySelector<HTMLButtonElement>('.gcp-auto')!.click()
    expect(onPick).toHaveBeenLastCalledWith(null)
  })

  it('More Colors opens our own colour square and hex field, never a native picker', async () => {
    document.documentElement.lang = 'de'
    const c = render('#ff0000', { moreColors: 'More Colors…' })
    expect(c.querySelector('input[type="color"]')).toBeNull()
    expect(c.querySelector('[role="slider"]')).toBeNull()
    const more = c.querySelector<HTMLButtonElement>('.gcp-more')!
    more.click()
    await shown(c, '.gcp-hex')
    expect(more.getAttribute('aria-expanded')).toBe('true')
    const names = [...c.querySelectorAll('[role="slider"]')].map((s) =>
      s.getAttribute('aria-label'),
    )
    // the square and hue only: a field's colour is opaque
    expect(names).toEqual(['Farbe', 'Farbton'])
    expect(c.querySelector<HTMLInputElement>('.gcp-hex')!.value).toBe('#ff0000')
    document.documentElement.lang = ''
  })

  it('More Colors reports live input without closing, or picks without a live handler', async () => {
    const onPick = vi.fn()
    const onMoreInput = vi.fn()
    const type = async (c: HTMLElement, text: string) => {
      c.querySelector<HTMLButtonElement>('.gcp-more')!.click()
      await shown(c, '.gcp-hex')
      const hex = c.querySelector<HTMLInputElement>('.gcp-hex')!
      hex.value = text
      hex.dispatchEvent(new Event('input', { bubbles: true }))
      flushSync()
    }
    let c = render(null, { onPick, onMoreInput, moreColors: 'More Colors…' })
    await type(c, '#123456')
    expect(onMoreInput).toHaveBeenCalledWith('#123456')
    expect(onPick).not.toHaveBeenCalled()
    void unmount(app!)
    c = render(null, { onPick, moreColors: 'More Colors…' })
    await type(c, '#abcdef')
    expect(onPick).toHaveBeenCalledWith('#ABCDEF')
  })
})
