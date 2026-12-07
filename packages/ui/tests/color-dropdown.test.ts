// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The suite's colour field (docs/spec/shell.md, Colours are the shared picker).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
  const typeHex = (text: string) => {
    if (!target.querySelector('.gcp-hex')) click(target.querySelector('.gcp-more')!)
    const hex = target.querySelector<HTMLInputElement>('.gcp-hex')!
    hex.value = text
    hex.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  return { target, onPick, well, click, typeHex }
}

afterEach(() => {
  if (app) void unmount(app)
  app = null
  document.body.innerHTML = ''
})

describe('ColorDropdown colour field', () => {
  it('labels its palette in the page language and passes data attributes to its well', () => {
    document.documentElement.lang = 'fr'
    const { target, well, click } = field({ 'data-pe-tint': '' })
    expect(well.hasAttribute('data-pe-tint')).toBe(true)
    expect(well.getAttribute('aria-label')).toBe('Fill')
    click(well)
    expect(target.querySelector('.gcp-drop .gcp-palette')).not.toBeNull()
    expect(target.querySelector('.gcp-more')!.textContent).toContain('Autres couleurs…')
    document.documentElement.lang = ''
  })

  it('live More Colors picks as it moves and keeps the palette open', () => {
    const { target, onPick, well, click, typeHex } = field()
    click(well)
    typeHex('#123456')
    expect(onPick).toHaveBeenCalledWith('#123456')
    expect(target.querySelector('.gcp-palette')).not.toBeNull()
  })

  it('without live, More Colors shows in the well and picks once when the palette closes', () => {
    const { target, onPick, well, click, typeHex } = field({ live: false })
    click(well)
    typeHex('#123')
    typeHex('#123456')
    expect(onPick).not.toHaveBeenCalled()
    expect(well.style.background).toBe('rgb(18, 52, 86)')
    click(well)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith('#123456')
    expect(target.querySelector('.gcp-palette')).toBeNull()
  })

  it('a swatch picks at once and closes', () => {
    const { target, onPick, well, click } = field({ live: false })
    click(well)
    click(target.querySelector('.gcp-swatch')!)
    expect(onPick).toHaveBeenCalledTimes(1)
    expect(onPick).toHaveBeenCalledWith('#ffffff')
    expect(target.querySelector('.gcp-palette')).toBeNull()
  })
})
