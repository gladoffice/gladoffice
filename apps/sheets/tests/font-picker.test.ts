// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The ribbon's font box and Format Cells' Font tab are the shared picker
// (docs/spec/fonts.md, Sheets): device fonts are listed in full only from the picker's
// own click, and a picked GladOffice font loads before the format applies.
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import FontFamilyBox from '../src/chrome/controls/FontFamilyBox.svelte'
import FormatCellsDialog from '../src/chrome/dialogs/FormatCellsDialog.svelte'
import { click, keydown, mountChromePart, type Mounted } from './chrome-harness'

const loads: {
  family: string
  weight: number | undefined
  text: string | undefined
  done: () => void
}[] = []
vi.mock('@gladoffice/fonts', async (original) => ({
  ...(await original<typeof import('@gladoffice/fonts')>()),
  ensureFont: (family: string, weight?: number, text?: string) =>
    new Promise<void>((done) => loads.push({ family, weight, text, done })),
}))

let mounted: Mounted | null = null
let query: ReturnType<typeof vi.fn>
beforeEach(async () => {
  loads.length = 0
  query = vi.fn(async () => {
    throw new DOMException('denied', 'NotAllowedError')
  })
  ;(window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts = query
  const { resetDeviceFonts } = await import('@gladoffice/fonts')
  resetDeviceFonts()
})
afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
  delete (window as unknown as { queryLocalFonts?: unknown }).queryLocalFonts
})

/** The picker's row for a family, once its chunk has loaded and the search shows it. */
async function pickerRow(family: string): Promise<HTMLElement> {
  const search = await vi.waitFor(() => {
    const input = document.querySelector<HTMLInputElement>('.font-picker input')
    if (!input) throw new Error('The picker has not loaded yet.')
    return input
  }, 15_000)
  search.value = family
  search.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  return vi.waitFor(() => {
    const row = document.querySelector<HTMLElement>(`[data-font-family="${family}"]`)
    if (!row) throw new Error(`${family} is not listed.`)
    return row
  })
}

describe('the ribbon font box', () => {
  it('opens the shared picker and applies a pick once its GladOffice font has loaded', async () => {
    mounted = mountChromePart(
      FontFamilyBox,
      { label: 'Font', value: 'Calibri' },
      { actions: { selectionText: () => 'Total 42' } },
    )
    click(mounted.target.querySelector('button.font-name')!)
    click(await pickerRow('Pacifico'))
    await vi.waitFor(() => expect(loads.length).toBe(2), 15_000)
    expect(loads.map(({ family, weight, text }) => [family, weight, text])).toEqual([
      ['Pacifico', 400, 'Total 42'],
      ['Pacifico', 700, 'Total 42'],
    ])
    // the format waits for the font
    expect(mounted.commands).toEqual([])
    for (const load of loads) load.done()
    await vi.waitFor(() => expect(mounted!.commands).toEqual(['font-family:Pacifico']))
    // the popover closed with the pick
    expect(document.querySelector('.font-picker')).toBeNull()
  })

  it('applies a device font at once', async () => {
    mounted = mountChromePart(
      FontFamilyBox,
      { label: 'Font', value: 'Calibri' },
      {
        actions: { selectionText: () => '' },
        snapshot: {},
      },
    )
    click(mounted.target.querySelector('button.font-name')!)
    // the current family is listed (under "In this document" here: nothing is installed)
    click(await pickerRow('Calibri'))
    await vi.waitFor(() => expect(mounted!.commands).toEqual(['font-family:Calibri']), 15_000)
    expect(loads).toEqual([])
  })

  it('Escape and a pick give the focus back to the font box', async () => {
    mounted = mountChromePart(
      FontFamilyBox,
      { label: 'Font', value: 'Calibri' },
      { actions: { selectionText: () => '' }, snapshot: {} },
    )
    const box = mounted.target.querySelector<HTMLButtonElement>('button.font-name')!
    click(box)
    await pickerRow('Calibri')
    const search = document.querySelector<HTMLInputElement>('.font-picker input')!
    search.focus()
    keydown(search, { key: 'Escape' })
    flushSync()
    expect(document.querySelector('.font-picker')).toBeNull()
    expect(document.activeElement).toBe(box)
    click(box)
    const row = await pickerRow('Calibri')
    row.focus()
    click(row)
    expect(document.activeElement).toBe(box)
  })
})

describe('Format Cells', () => {
  it('device font enumeration asks only from its own click and asks again after a denial', async () => {
    mounted = mountChromePart(FormatCellsDialog, {}, { actions: { anchorValue: () => 1 } })
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (button) => button.textContent === 'Font',
    )!
    click(tab)
    await pickerRow('Pacifico')
    // opening the dialog and its Font tab asked nothing
    expect(query).not.toHaveBeenCalled()
    const search = document.querySelector<HTMLInputElement>('.font-picker input')!
    search.value = ''
    search.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    const listAll = () => document.querySelector<HTMLElement>('[data-font-list-all]')!
    click(listAll())
    await vi.waitFor(() => expect(query).toHaveBeenCalledTimes(1))
    // denied: the row stays, and the next click (once the first has settled) asks again
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(listAll()).not.toBeNull()
    click(listAll())
    await vi.waitFor(() => expect(query).toHaveBeenCalledTimes(2))
  })

  it('a picked GladOffice font loads before OK applies it', async () => {
    mounted = mountChromePart(
      FormatCellsDialog,
      {},
      {
        actions: { anchorValue: () => 1, selectionText: () => 'abc' },
        snapshot: { selectionFormat: { fontFamily: 'Calibri' } as never },
      },
    )
    const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (button) => button.textContent === 'Font',
    )!
    click(tab)
    click(await pickerRow('Pacifico'))
    click(document.querySelector<HTMLElement>('.gladoffice-dialog-primary')!)
    await vi.waitFor(() => expect(loads.length).toBe(2), 15_000)
    expect(mounted.commands).toEqual([])
    for (const load of loads) load.done()
    await vi.waitFor(() => expect(mounted!.commands).toEqual(['font-family:Pacifico']))
  })
})
