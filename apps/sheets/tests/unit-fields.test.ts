// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Units inside number fields (docs/spec/shell.md, UI consistency): the Sheets fields that
// show a size, a length or a percentage draw their unit inside, and a typed value with a unit
// converts to the field's unit.
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import Chrome from '../src/chrome/Chrome.svelte'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { EMPTY_SNAPSHOT } from '../src/chrome/types'
import { click, dialogCard, keydown, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  document.body.innerHTML = ''
})

/** The unit drawn inside `input`, read through its accessible description. */
function unitOf(input: HTMLInputElement): string | null {
  const id = input.getAttribute('aria-describedby')
  return id ? (document.getElementById(id)?.textContent ?? null) : null
}

/** Types `text` into `input` and presses Enter. */
function typeAndEnter(input: HTMLInputElement, text: string): void {
  input.focus()
  input.value = text
  input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
  flushSync()
  keydown(input, { key: 'Enter' })
  flushSync()
}

const selectionFormat = {
  ...({} as NonNullable<typeof EMPTY_SNAPSHOT.selectionFormat>),
  fontSize: 11,
}

describe('sheets: the font size field shows its unit', () => {
  it('in the ribbon, and a typed unit converts to points', () => {
    mounted = mountChromePart(Chrome, {}, { snapshot: { selectionFormat } })
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
    expect(unitOf(input)).toBe('pt')
    expect(input.closest('.menu-select-unit')).not.toBeNull()
    typeAndEnter(input, '16px')
    typeAndEnter(input, '14磅')
    typeAndEnter(input, '1em')
    typeAndEnter(input, '500')
    expect(mounted.commands).toEqual(['font-size:12', 'font-size:14'])
  })

  it('in Format Cells, and a typed unit converts to points', async () => {
    mounted = mountChromePart(
      Dialogs,
      {},
      {
        actions: { activeCell: () => 'A1', anchorValue: () => null },
        snapshot: { selectionFormat },
      },
    )
    mounted.chrome.run('format-cells')
    flushSync()
    const dialog = await dialogCard(mounted.target)
    click([...dialog.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === 'Font')!)
    const input = dialog.querySelector<HTMLInputElement>('input[aria-label="Size"]')!
    expect(unitOf(input)).toBe('pt')
    expect(input.value).toBe('11')
    typeAndEnter(input, '16px')
    expect(input.value).toBe('12')
    click([...dialog.querySelectorAll('button')].find((button) => button.textContent === 'OK')!)
    await new Promise((resolve) => setTimeout(resolve))
    expect(mounted.commands).toContain('font-size:12')
  })
})

describe('sheets: the row height field shows its unit', () => {
  async function open(axis: 'row' | 'col') {
    mounted = mountChromePart(Dialogs, {})
    mounted.chrome.openDialog({ kind: 'axis-size', axis })
    flushSync()
    const dialog = await dialogCard(mounted.target)
    return { dialog, input: dialog.querySelector<HTMLInputElement>('input')! }
  }

  it('in points, and a typed unit converts to points', async () => {
    const { dialog, input } = await open('row')
    expect(unitOf(input)).toBe('pt')
    expect(dialog.textContent).toContain('Row height')
    expect(dialog.textContent).not.toContain('(points)')
    typeAndEnter(input, '1cm')
    expect(mounted!.commands).toEqual(['row-height:28.35'])
  })

  it('a height out of range is refused before it is rounded', async () => {
    const { input } = await open('row')
    typeAndEnter(input, '-0.001')
    typeAndEnter(input, '409.501')
    expect(mounted!.commands).toEqual([])
  })

  it('a column width in characters keeps its label and has no length unit', async () => {
    const { dialog, input } = await open('col')
    expect(unitOf(input)).toBeNull()
    expect(dialog.textContent).toContain('Column width (characters)')
    typeAndEnter(input, '12.5')
    expect(mounted!.commands).toEqual(['col-width:12.5'])
  })
})

describe('sheets: the zoom field shows its unit', () => {
  it('in percent, and a typed percent sign is read', async () => {
    mounted = mountChromePart(Dialogs, {}, { snapshot: { zoomPercent: 100 } })
    mounted.chrome.openDialog({ kind: 'zoom' })
    flushSync()
    const dialog = await dialogCard(mounted.target)
    const input = dialog.querySelector<HTMLInputElement>('[data-command="dialog.zoom.percent"]')!
    expect(unitOf(input)).toBe('%')
    typeAndEnter(input, '150%')
    expect(mounted.commands).toEqual(['zoom:150'])
  })

  it('ArrowUp and ArrowDown step the percent by 10', async () => {
    mounted = mountChromePart(Dialogs, {}, { snapshot: { zoomPercent: 100 } })
    mounted.chrome.openDialog({ kind: 'zoom' })
    flushSync()
    const dialog = await dialogCard(mounted.target)
    const input = dialog.querySelector<HTMLInputElement>('[data-command="dialog.zoom.percent"]')!
    for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown'])
      flushSync(() => input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
    expect(input.value).toBe('110')
    typeAndEnter(input, input.value)
    expect(mounted.commands).toEqual(['zoom:110'])
  })
})
