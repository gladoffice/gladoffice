// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md, Two groups: a host with its own combobox (Docs' ribbon font box)
// drives the picker without its search box.
import { cleanup, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import FontPicker from '../src/FontPicker.svelte'
import { FONT_CATALOG } from '../src/catalog'
import { resetDeviceFonts } from '../src/device'
import { serveOwnOrigin } from './helpers'

// Load the URL table (thousands of font files Vitest transforms one by one, seconds on a
// busy machine) before the tests, so their waits measure the picker, not the transform.
// Only the table: a family declared here would hide the fetches the tests look for.
beforeAll(() => import('../src/urls'), 60_000)
beforeEach(() => resetDeviceFonts())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('a host combobox drives the picker without its search box or focus', async () => {
  class FakeFontFace {
    constructor(
      _family: string,
      private src: string,
    ) {}
    load() {
      return this.src === 'local("Georgia")'
        ? Promise.resolve(this)
        : Promise.reject(new Error('not installed'))
    }
  }
  vi.stubGlobal('FontFace', FakeFontFace)
  const host = document.body.appendChild(document.createElement('input'))
  host.focus()
  const view = render(FontPicker, {
    value: 'Inter',
    onPick: () => {},
    searchBox: false,
    query: 'ge',
    activeFamily: 'Georgia',
  })
  await vi.waitFor(() => expect(document.querySelector('[data-group="device"]')).not.toBeNull())
  // no search box of its own, and the host keeps focus
  expect(document.querySelector('input[role="combobox"]')).toBeNull()
  expect(document.activeElement).toBe(host)
  // the host's text filters, the host's family is highlighted
  const families = [...document.querySelectorAll('[role="option"][data-font-family]')].map((o) =>
    o.getAttribute('data-font-family'),
  )
  expect(families[0]).toBe('Georgia')
  expect(families.every((f) => f!.toLowerCase().includes('ge'))).toBe(true)
  expect(document.querySelector('.row.active')?.getAttribute('data-font-family')).toBe('Georgia')
  // the host steps through the fonts
  const picker = view.component as unknown as {
    step: (from: string | null | undefined, by: 1 | -1) => string | null
  }
  expect(picker.step('Georgia', 1)).toBe(families[1])
  expect(picker.step(families[1], -1)).toBe('Georgia')
  expect(picker.step('Georgia', -1)).toBeNull()
  expect(picker.step(undefined, 1)).toBe('Georgia')
  await view.rerender({ activeFamily: families[1] })
  flushSync()
  expect(document.querySelector('.row.active')?.getAttribute('data-font-family')).toBe(families[1])
})

it('a family the host keeps unloaded is listed and picked but never loaded', async () => {
  const requested = serveOwnOrigin()
  const picked = vi.fn()
  render(FontPicker, { value: 'Lato', onPick: picked, loads: (family) => family !== 'Inter' })
  const inter = await vi.waitFor(() => {
    const row = document.querySelector<HTMLElement>('[data-font-family="Inter"]')
    expect(row).not.toBeNull()
    return row!
  })
  // its row shows its name in the UI font
  expect(inter.querySelector<HTMLElement>('.name')!.style.fontFamily).toBe('')
  inter.click()
  expect(picked).toHaveBeenCalledWith('Inter')
  // the rows around it load their previews; Inter does not
  await vi.waitFor(() => expect(requested.some((url) => url.includes('/roboto/'))).toBe(true), {
    timeout: 5000,
  })
  expect(requested.some((url) => url.includes('/inter/'))).toBe(false)
})

it('a symbol font is listed with its name in the UI font', async () => {
  class FakeFontFace {
    constructor(
      _family: string,
      private src: string,
    ) {}
    load() {
      return ['local("Wingdings")', 'local("Arial")'].includes(this.src)
        ? Promise.resolve(this)
        : Promise.reject(new Error('not installed'))
    }
  }
  vi.stubGlobal('FontFace', FakeFontFace)
  render(FontPicker, { value: 'Arial', onPick: () => {}, documentFamilies: ['Wingdings'] })
  const name = (family: string) =>
    document.querySelector<HTMLElement>(`[data-font-family="${family}"] .name`)
  await vi.waitFor(() => expect(name('Wingdings')).not.toBeNull())
  expect(name('Wingdings')!.style.fontFamily).toBe('')
  expect(name('Arial')!.style.fontFamily).toContain('Arial')
})

// docs/spec/fonts.md (the picker's search): the names-first code loads with the first search
it("the host's search loads the names-first order and the list follows it", async () => {
  vi.stubGlobal(
    'FontFace',
    class {
      load() {
        return Promise.reject(new Error('not installed'))
      }
    },
  )
  render(FontPicker, { value: 'Inter', onPick: () => {}, searchBox: false, query: 'noto sans' })
  const hosted = () =>
    [...document.querySelectorAll('[role="option"][data-group="gladoffice"]')].map((o) =>
      o.getAttribute('data-font-family'),
    )
  // by popularity alone another family holding "noto sans" comes first
  expect(FONT_CATALOG.find((font) => font.f.toLowerCase().includes('noto sans'))!.f).not.toBe(
    'Noto Sans',
  )
  await vi.waitFor(() => expect(hosted()[0]).toBe('Noto Sans'))
})
