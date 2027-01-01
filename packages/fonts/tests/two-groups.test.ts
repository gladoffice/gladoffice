// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md, Two groups
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FontPicker from '../src/FontPicker.svelte'
import { resetDeviceFonts } from '../src/device'
import { pickScript } from './script-filter'

/** The machine has these fonts: `local()` finds them by any of their names. */
function installed(...names: string[]) {
  const loads: string[] = []
  class FakeFontFace {
    constructor(
      _family: string,
      private src: string,
    ) {}
    load() {
      loads.push(this.src)
      return names.some((n) => this.src === `local(${JSON.stringify(n)})`)
        ? Promise.resolve(this)
        : Promise.reject(new Error('not installed'))
    }
  }
  vi.stubGlobal('FontFace', FakeFontFace)
  return loads
}

function localFontAccess(query: () => Promise<unknown[]>) {
  const spy = vi.fn(query)
  Object.defineProperty(window, 'queryLocalFonts', { value: spy, configurable: true })
  return spy
}

const groups = () =>
  [...document.querySelectorAll('[data-font-group]')].map((g) => g.getAttribute('data-font-group'))
const familiesIn = (group: string) =>
  [...document.querySelectorAll(`[role="option"][data-group="${group}"]`)].map((o) =>
    o.getAttribute('data-font-family'),
  )
/** the GladOffice families proper: the rows without a metric-compatible face note */
const hostedIn = () =>
  [...document.querySelectorAll('[role="option"][data-group="gladoffice"]:not([data-face])')].map(
    (o) => o.getAttribute('data-font-family'),
  )
/** the Office families drawn with a metric-compatible face, with their notes */
const officeRows = () =>
  [...document.querySelectorAll<HTMLElement>('[role="option"][data-face]')].map((o) => [
    o.getAttribute('data-font-family'),
    o.querySelector('.face')?.textContent,
  ])
const listAllRow = () => document.querySelector<HTMLElement>('[data-font-list-all]')

const settle = () =>
  vi.waitFor(() => expect(familiesIn('device').length).toBeGreaterThan(0), { timeout: 2000 })

beforeEach(() => resetDeviceFonts())
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'queryLocalFonts')
})

describe('two groups', () => {
  it('the picker filters and selects the new Simplified Chinese families', async () => {
    installed('Arial')
    const picked = vi.fn()
    render(FontPicker, { value: 'Inter', onPick: picked, filters: true })
    await settle()
    await pickScript('chinese-simplified')
    const search = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
    for (const [family, style] of [
      ['GladOffice WenKai GB', 'Kai / Regular script'],
      ['GladOffice Joy Sans', 'Hei / Gothic'],
      ['Zhuque Fangsong', 'Fangsong'],
      ['Resource Han Rounded CN', 'Rounded'],
      ['Fusion Pixel 12px', 'Decorative'],
    ]) {
      await fireEvent.input(search, { target: { value: family } })
      const button = [...document.querySelectorAll('button')].find(
        (el) => el.textContent === style,
      )!
      expect(button, style).toBeDefined()
      await fireEvent.click(button)
      expect(familiesIn('gladoffice')).toEqual([family])
      expect(familiesIn('device')).toEqual([])
      await fireEvent.click(document.querySelector(`[data-font-family="${family}"]`)!)
      expect(picked).toHaveBeenLastCalledWith(family)
    }
  })

  it('the picker filters and selects both Xiaolai families in GladOffice fonts', async () => {
    installed('Arial')
    const picked = vi.fn()
    render(FontPicker, { value: 'Inter', onPick: picked })
    await settle()
    const search = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
    await fireEvent.input(search, { target: { value: 'Xiaolai' } })
    expect(familiesIn('gladoffice').sort()).toEqual(['Xiaolai Mono SC', 'Xiaolai SC'])
    expect(familiesIn('device')).toEqual([])
    for (const family of ['Xiaolai SC', 'Xiaolai Mono SC']) {
      await fireEvent.click(document.querySelector(`[data-font-family="${family}"]`)!)
      expect(picked).toHaveBeenLastCalledWith(family)
    }
    // Enter that ends an input method's composition is not a choice
    picked.mockClear()
    await fireEvent.keyDown(search, { key: 'ArrowDown' })
    await fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
    expect(picked).not.toHaveBeenCalled()
    await fireEvent.keyDown(search, { key: 'Enter' })
    expect(picked).toHaveBeenCalledOnce()
  })

  it("every editor's font picker lists device fonts and GladOffice fonts in the same groups", async () => {
    installed('Arial', 'Georgia')
    render(FontPicker, { value: 'Inter', onPick: () => {} })
    await settle()
    expect(groups()).toEqual(['device', 'gladoffice'])
    expect(familiesIn('device')).toEqual(['Arial', 'Georgia'])
    expect(hostedIn()[0]).toBe('Inter')
    const listbox = document.querySelector('[role="listbox"]')!
    expect(listbox.getAttribute('aria-label')).toBe('Font family')
    // a device row previews its own face; the current font is the selected option
    const arial = document.querySelector<HTMLElement>('[data-font-family="Arial"] .name')!
    expect(arial.style.fontFamily).toContain('Arial')
    expect(
      document.querySelector('[data-font-family="Inter"]')!.getAttribute('aria-selected'),
    ).toBe('true')
    // the search filters both groups
    const search = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
    await fireEvent.input(search, { target: { value: 'ar' } })
    expect(familiesIn('device')).toEqual(['Arial'])
    expect(familiesIn('gladoffice').every((f) => f!.toLowerCase().includes('ar'))).toBe(true)
  })

  it('common device fonts are found without a permission prompt', async () => {
    const loads = installed('Calibri', 'Times New Roman')
    const query = localFontAccess(async () => [])
    render(FontPicker, { value: 'Inter', onPick: () => {} })
    await settle()
    expect(familiesIn('device')).toEqual(['Calibri', 'Times New Roman'])
    expect(query).not.toHaveBeenCalled()
    // the probe is FontFace(local()) over the common Office and system families
    expect(loads).toContain('local("Calibri")')
    expect(loads).toContain('local("Segoe UI")')
  })

  it('device font enumeration asks only from its own click and asks again after a denial', async () => {
    installed('Arial')
    const denied = new DOMException('denied', 'NotAllowedError')
    const query = localFontAccess(async () => [])
    query.mockRejectedValueOnce(denied).mockResolvedValueOnce([
      { family: 'Zebra Sans', style: 'Regular', fullName: 'Zebra Sans', postscriptName: 'Zebra' },
      { family: 'Arial', style: 'Regular', fullName: 'Arial', postscriptName: 'ArialMT' },
    ])
    const picked = vi.fn()
    render(FontPicker, { value: 'Inter', onPick: picked })
    await settle()
    expect(query).not.toHaveBeenCalled()

    await fireEvent.click(listAllRow()!)
    expect(query).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(listAllRow()).not.toBeNull())
    expect(familiesIn('device')).toEqual(['Arial'])

    // the denial was not remembered: the row asks again
    await fireEvent.click(listAllRow()!)
    expect(query).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(familiesIn('device')).toEqual(['Arial', 'Zebra Sans']))
    expect(listAllRow()).toBeNull()
    expect(picked).not.toHaveBeenCalled()
  })

  it('a browser without Local Font Access hides the enumeration row and keeps the probed fonts', async () => {
    installed('Verdana')
    render(FontPicker, { value: 'Inter', onPick: () => {} })
    await settle()
    expect(familiesIn('device')).toEqual(['Verdana'])
    expect(listAllRow()).toBeNull()
  })

  it('the font the document uses is listed even when neither group has it', async () => {
    installed('Arial')
    const picked = vi.fn()
    render(FontPicker, {
      value: 'Mystery Grotesk',
      documentFamilies: ['Other Doc Font', 'Arial', 'Inter', 'sans-serif'],
      onPick: picked,
      height: 100_000,
    })
    await settle()
    expect(groups()).toEqual(['device', 'gladoffice', 'document'])
    expect(familiesIn('document')).toEqual(['Other Doc Font', 'Mystery Grotesk'])
    const current = document.querySelector('[data-font-family="Mystery Grotesk"]')!
    expect(current.getAttribute('aria-selected')).toBe('true')
    expect(current.getAttribute('title')).toBe('Not available on this device')
    // a GladOffice or installed family is listed in its own group, not again
    expect(familiesIn('document')).not.toContain('Inter')
    expect(familiesIn('device')).toEqual(['Arial'])
  })

  it('the keyboard moves through the options and picks one', async () => {
    installed('Arial')
    const picked = vi.fn()
    render(FontPicker, { value: 'Inter', onPick: picked })
    await settle()
    const search = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
    expect(document.activeElement).toBe(search)
    await fireEvent.keyDown(search, { key: 'ArrowDown' })
    const active = search.getAttribute('aria-activedescendant')!
    expect(document.getElementById(active)!.getAttribute('data-font-family')).toBe('Arial')
    await fireEvent.keyDown(search, { key: 'ArrowDown' })
    await fireEvent.keyDown(search, { key: 'Enter' })
    // the GladOffice fonts start with the Office families drawn with metric-compatible faces
    expect(picked).toHaveBeenCalledWith('Calibri')
  })

  it('without Office fonts installed the picker lists the Office families under GladOffice fonts with their faces', async () => {
    installed('Verdana')
    render(FontPicker, { value: 'Inter', onPick: () => {}, height: 100_000 })
    await settle()
    expect(groups()).toEqual(['device', 'gladoffice'])
    expect(familiesIn('device')).toEqual(['Verdana'])
    expect(officeRows()).toEqual([
      ['Calibri', 'Carlito'],
      ['Cambria', 'Caladea'],
      ['Arial', 'Liberation Sans'],
      ['Times New Roman', 'Liberation Serif'],
      ['Courier New', 'Liberation Mono'],
    ])
    // they come first in the group, before the GladOffice families proper
    expect(familiesIn('gladoffice').slice(0, 5)).toEqual(officeRows().map(([f]) => f))
    // the aliases are not listed unless the document names them
    expect(familiesIn('gladoffice')).not.toContain('Helvetica')
    const calibri = document.querySelector<HTMLElement>('[data-font-family="Calibri"]')!
    expect(calibri.getAttribute('title')).toBeNull()
    expect(calibri.classList.contains('unavailable')).toBe(false)
    // the row previews the Office name: the editor's declared face draws it
    expect(calibri.querySelector<HTMLElement>('.name')!.style.fontFamily).toContain('Calibri')
  })

  it('an installed Office family is listed only under On this device', async () => {
    installed('Calibri', 'Arial')
    render(FontPicker, { value: 'Inter', onPick: () => {}, height: 100_000 })
    await settle()
    expect(familiesIn('device')).toEqual(['Calibri', 'Arial'])
    expect(officeRows().map(([f]) => f)).toEqual(['Cambria', 'Times New Roman', 'Courier New'])
    expect(document.querySelectorAll('[data-font-family="Calibri"]')).toHaveLength(1)
  })

  it("picking an Office family writes its Office name, never the face's", async () => {
    installed('Verdana')
    const picked = vi.fn()
    render(FontPicker, { value: 'Inter', onPick: picked })
    await settle()
    const search = document.querySelector<HTMLInputElement>('input[role="combobox"]')!
    await fireEvent.input(search, { target: { value: 'calibri' } })
    expect(familiesIn('gladoffice')).toEqual(['Calibri'])
    await fireEvent.click(document.querySelector('[data-font-family="Calibri"]')!)
    expect(picked).toHaveBeenLastCalledWith('Calibri')
    // the face's name is not a search hit: it is never a family of its own
    await fireEvent.input(search, { target: { value: 'carlito' } })
    expect(familiesIn('gladoffice')).toEqual([])
  })

  it("a document's Office family is not shown as unavailable and its alias is listed once", async () => {
    installed('Verdana')
    render(FontPicker, {
      value: 'Times',
      documentFamilies: ['Helvetica', 'Calibri', 'helvetica'],
      onPick: () => {},
      height: 100_000,
    })
    await settle()
    expect(groups()).toEqual(['device', 'gladoffice'])
    expect(officeRows()).toEqual([
      ['Calibri', 'Carlito'],
      ['Cambria', 'Caladea'],
      ['Arial', 'Liberation Sans'],
      ['Helvetica', 'Liberation Sans'],
      ['Times New Roman', 'Liberation Serif'],
      ['Times', 'Liberation Serif'],
      ['Courier New', 'Liberation Mono'],
    ])
    const times = document.querySelector('[data-font-family="Times"]')!
    expect(times.getAttribute('aria-selected')).toBe('true')
    expect(times.getAttribute('title')).toBeNull()
  })

  it('the metric-compatible faces are never listed as families of their own', async () => {
    installed('Arial')
    localFontAccess(async () =>
      ['Liberation Sans', 'Carlito', 'Caladea', 'Zebra Sans'].map((family) => ({
        family,
        style: 'Regular',
        fullName: family,
        postscriptName: family.replace(' ', ''),
      })),
    )
    render(FontPicker, { value: 'Inter', onPick: () => {}, height: 100_000 })
    await settle()
    await fireEvent.click(listAllRow()!)
    await vi.waitFor(() => expect(familiesIn('device')).toEqual(['Arial', 'Zebra Sans']))
    const all = [...document.querySelectorAll('[role="option"]')].map((o) =>
      o.getAttribute('data-font-family'),
    )
    for (const face of ['Carlito', 'Caladea', 'Liberation Sans', 'Liberation Serif'])
      expect(all).not.toContain(face)
  })

  it('a document that names a metric-compatible face still lists it', async () => {
    installed('Arial', 'Liberation Serif')
    render(FontPicker, {
      value: 'Liberation Serif',
      documentFamilies: ['Carlito'],
      onPick: () => {},
      height: 100_000,
    })
    await settle()
    expect(familiesIn('device')).toEqual(['Arial', 'Liberation Serif'])
    expect(familiesIn('document')).toEqual(['Carlito'])
  })
})
