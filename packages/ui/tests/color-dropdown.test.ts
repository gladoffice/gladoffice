// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The suite's colour field (docs/spec/shell.md, Colours are the shared picker).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { onPressOutside } from '../src/popover-dismiss'
import ColorDropdown from '../src/svelte/ColorDropdown.svelte'

let app: ReturnType<typeof mount> | null = null

function field(extra: Record<string, unknown> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const onPick = vi.fn()
  app = mount(ColorDropdown, {
    target,
    props: { label: 'Fill', value: '#ff0000', onPick, ...extra },
  })
  flushSync()
  const well = target.querySelector<HTMLButtonElement>('.color-well')!
  const click = (el: Element) => {
    ;(el as HTMLElement).click()
    flushSync()
  }
  // the palette and More Colors' square load on first use
  const show = async (selector: string) =>
    vi.waitFor(() => {
      flushSync()
      expect(target.querySelector(selector)).not.toBeNull()
    })
  const open = async () => {
    click(well)
    await show('.gcp-palette')
  }
  const typeHex = async (text: string) => {
    if (!target.querySelector('.gcp-hex')) {
      click(target.querySelector('.gcp-more')!)
      await show('.gcp-hex')
    }
    const hex = target.querySelector<HTMLInputElement>('.gcp-hex')!
    hex.value = text
    hex.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  return { target, onPick, well, click, open, typeHex }
}

// the palette compiles on its first import, which under load outlasts the first test
beforeAll(() => import('../src/svelte/ColorPicker.svelte'))

afterEach(() => {
  if (app) void unmount(app)
  app = null
  document.body.innerHTML = ''
})

describe('ColorDropdown colour field', () => {
  it("the swatches are named in the page's language", async () => {
    document.documentElement.lang = 'fr'
    const { target, open } = field()
    await open()
    const names = [...target.querySelectorAll('.gcp-theme-base .gcp-swatch')].map((swatch) => [
      swatch.getAttribute('aria-label'),
      swatch.getAttribute('title'),
    ])
    expect(names).toHaveLength(10)
    expect(names[0]).toEqual(['Blanc', 'Blanc'])
    document.documentElement.removeAttribute('lang')
  })

  it('loads its palette on first open, labelled in the page language, and passes data attributes to its well', async () => {
    document.documentElement.lang = 'fr'
    const { target, well, open } = field({ 'data-pe-tint': '' })
    expect(well.hasAttribute('data-pe-tint')).toBe(true)
    expect(well.getAttribute('aria-label')).toBe('Fill')
    expect(target.querySelector('.gcp-palette')).toBeNull()
    await open()
    expect(target.querySelector('.gcp-drop .gcp-palette')).not.toBeNull()
    expect(target.querySelector('.gcp-more')!.textContent).toContain('Autres couleurs…')
    document.documentElement.lang = ''
  })

  it('a value given as CSS rgba() shows as that colour in the palette, not black', async () => {
    // SVG's PNG export passes the project's rgba() background as the Custom colour
    const { target, click, open } = field({ value: 'rgba(0, 128, 255, 0.5)' })
    await open()
    click(target.querySelector('.gcp-more')!)
    await vi.waitFor(() => {
      flushSync()
      expect(target.querySelector<HTMLInputElement>('.gcp-hex')?.value.toLowerCase()).toMatch(
        /^#?0080ff$/,
      )
    })
  })

  it('live More Colors picks as it moves and keeps the palette open', async () => {
    const { target, onPick, open, typeHex } = field()
    await open()
    await typeHex('#123456')
    expect(onPick).toHaveBeenCalledWith('#123456')
    expect(target.querySelector('.gcp-palette')).not.toBeNull()
  })

  it('without live, More Colors shows in the well and picks once when the palette closes', async () => {
    const { target, onPick, well, click, open, typeHex } = field({ live: false })
    await open()
    await typeHex('#123')
    await typeHex('#123456')
    expect(onPick).not.toHaveBeenCalled()
    expect(well.style.background).toBe('rgb(18, 52, 86)')
    click(well)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith('#123456')
    expect(target.querySelector('.gcp-palette')).toBeNull()
  })

  it('a swatch picks at once and closes', async () => {
    const { target, onPick, click, open } = field({ live: false })
    await open()
    click(target.querySelector('.gcp-swatch')!)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith('#ffffff')
    expect(target.querySelector('.gcp-palette')).toBeNull()
  })

  it('a pick reports one bubbling change when the palette closes, as a colour input did', async () => {
    const { target, click, open, typeHex, well } = field()
    const change = vi.fn()
    // above the mount root, where Svelte's delegated handlers run
    document.body.addEventListener('change', change)
    await open()
    click(target.querySelector('.gcp-swatch')!)
    expect(change).toHaveBeenCalledTimes(1)
    await open()
    await typeHex('#123456')
    expect(change).toHaveBeenCalledTimes(1)
    click(well)
    expect(change).toHaveBeenCalledTimes(2)
    // opened and closed without a pick: no change
    await open()
    click(well)
    expect(change).toHaveBeenCalledTimes(2)
    // the hex field's own change on blur stays inside the open field
    await open()
    await typeHex('#654321')
    target.querySelector('.gcp-hex')!.dispatchEvent(new Event('change', { bubbles: true }))
    expect(change).toHaveBeenCalledTimes(2)
    document.body.removeEventListener('change', change)
  })

  it('a held colour is picked when an outer popover unmounts the open field', async () => {
    const { onPick, open, typeHex } = field({ live: false })
    await open()
    await typeHex('#123456')
    void unmount(app!)
    app = null
    expect(onPick).toHaveBeenCalledExactlyOnceWith('#123456')
  })

  it('a held colour is picked when the keyboard leaves the open palette', async () => {
    // Design's scheme colours: Light or Dark, switched next, must not get the other's colour
    const { target, onPick, open, typeHex } = field({ live: false })
    const next = document.body.appendChild(document.createElement('button'))
    await open()
    await typeHex('#123456')
    const hex = target.querySelector<HTMLInputElement>('.gcp-hex')!
    hex.focus()
    target.querySelector<HTMLElement>('.gcp-more')!.focus()
    expect(onPick).not.toHaveBeenCalled()
    next.focus()
    flushSync()
    expect(onPick).toHaveBeenCalledExactlyOnceWith('#123456')
    expect(target.querySelector('.gcp-palette')).toBeNull()
    expect(document.activeElement).toBe(next)
  })

  it('Escape closes the palette before a popover around the field', async () => {
    const { target, well, open } = field()
    const close = vi.fn()
    const off = onPressOutside(() => target, close, { escape: true })
    const escape = (on: Element) => {
      on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      flushSync()
    }
    for (const on of [well, document.body]) {
      await open()
      escape(on)
      expect(target.querySelector('.gcp-palette')).toBeNull()
      expect(close).not.toHaveBeenCalled()
    }
    escape(well)
    expect(close).toHaveBeenCalledTimes(1)
    off()
  })

  it('inside a <label>, a press on the colour square keeps the palette open', async () => {
    const label = document.body.appendChild(document.createElement('label'))
    const { target, open, typeHex, click } = field()
    label.append(target)
    await open()
    await typeHex('#123456')
    click(target.querySelector('.gcp-custom')!.firstElementChild!)
    expect(target.querySelector('.gcp-palette')).not.toBeNull()
  })
})
