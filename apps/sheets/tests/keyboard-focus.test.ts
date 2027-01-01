// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Keyboard and names in the Sheets chrome (docs/spec/accessibility.md): the ribbon's tab
// list, the Watch Window's focus, and the dialogs' dropdowns.
import { flushSync, tick } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import Chrome from '../src/chrome/Chrome.svelte'
import InsertFunctionDialog from '../src/chrome/dialogs/InsertFunctionDialog.svelte'
import PivotDialog from '../src/chrome/dialogs/PivotDialog.svelte'
import SortDialog from '../src/chrome/dialogs/SortDialog.svelte'
import WatchWindow from '../src/chrome/panels/WatchWindow.svelte'
import { click, keydown, mountChromePart, type Mounted } from './chrome-harness'

let mounted: Mounted | undefined
afterEach(() => {
  mounted?.destroy()
  mounted = undefined
  localStorage.clear()
  document.body.replaceChildren()
})

const names = (root: ParentNode): (string | null)[] =>
  [...root.querySelectorAll('[role="combobox"]')].map((el) => el.getAttribute('aria-label'))

it('Sheets ribbon tabs take the arrow keys and Tab enters the tab list once', () => {
  mounted = mountChromePart(Chrome, {})
  const list = mounted.target.querySelector('.ribbon-tabs [role="tablist"]')!
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')]
  expect(tabs.length).toBeGreaterThan(5)
  const stops = () => tabs.filter((tab) => tab.tabIndex === 0).map((tab) => tab.textContent)
  expect(stops()).toEqual(['Home'])
  tabs[0]!.focus()
  keydown(tabs[0]!, { key: 'ArrowRight' })
  expect(document.activeElement).toBe(tabs[1])
  // the focus moves, the picked tab stays until Enter or Space
  expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
  keydown(tabs[1]!, { key: 'End' })
  expect(document.activeElement).toBe(tabs.at(-1))
  click(tabs[1]!)
  expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
  expect(stops()).toEqual(['Insert'])
})

it("the Sheets ribbon's tab list keeps its name whatever tab is chosen", () => {
  mounted = mountChromePart(Chrome, {})
  const list = mounted.target.querySelector('.ribbon-tabs [role="tablist"]')!
  expect(list.getAttribute('aria-label')).toBe('Ribbon tabs')
  click(list.querySelectorAll('[role="tab"]')[1]!)
  expect(list.getAttribute('aria-label')).toBe('Ribbon tabs')
  // what the tab shows is named after it
  const shown = mounted.target.querySelector('[role="tabpanel"]')!
  expect(shown.getAttribute('aria-label')).toBe('Insert')
})

it('the grid has the focus once the workbook is open, unless another part took it', () => {
  const focusGrid = vi.fn()
  mounted = mountChromePart(Chrome, {}, { actions: { focusGrid } })
  const { chrome } = mounted
  const open = () => {
    for (const openingWorkbook of [true, false]) {
      chrome.publish({ ...chrome.snapshot, openingWorkbook })
      flushSync()
    }
  }
  const inFrame = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  focusGrid.mockClear()
  open()
  expect(focusGrid).toHaveBeenCalledTimes(1)
  // a later snapshot is no opening
  chrome.publish({ ...chrome.snapshot, statusMessage: 'Saved' })
  flushSync()
  document.body.appendChild(document.createElement('input')).focus()
  open()
  // the shell has the focus, or the sheet opens behind another tab
  ;(document.activeElement as HTMLElement).blur()
  inFrame.mockReturnValue(false)
  open()
  expect(focusGrid).toHaveBeenCalledTimes(1)
  inFrame.mockRestore()
})

it('the Watch Window takes the focus, and Escape or its close button gives it back', () => {
  const opener = document.body.appendChild(document.createElement('button'))
  const closeWatch = vi.fn()
  const focusGrid = vi.fn()
  const open = (): HTMLElement => {
    mounted?.destroy()
    mounted = mountChromePart(
      WatchWindow,
      { cells: [] },
      { actions: { resolveWatch: () => null, closeWatch, focusGrid } },
    )
    return mounted.target.querySelector<HTMLElement>('.watch-window')!
  }
  opener.focus()
  let panel = open()
  expect(document.activeElement).toBe(panel.querySelector('.watch-add'))
  keydown(document.activeElement!, { key: 'Escape' })
  expect(closeWatch).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(opener)

  panel = open()
  click(panel.querySelector('.watch-close')!)
  expect(closeWatch).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(opener)
  expect(focusGrid).not.toHaveBeenCalled()

  // a folded ribbon group takes its button away: the grid gets the focus
  panel = open()
  opener.remove()
  keydown(panel.querySelector('.watch-add')!, { key: 'Escape' })
  expect(focusGrid).toHaveBeenCalledTimes(1)
})

it('a closed dialog gives the focus to the grid when its opener is gone', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  const focusGrid = vi.fn()
  for (const gone of [false, true]) {
    opener.focus()
    const dialog = mountChromePart(
      InsertFunctionDialog,
      { initialCategory: 'All' },
      { actions: { focusGrid, activeCell: () => 'A1', listFunctions: () => [] } },
    )
    if (gone) opener.remove()
    dialog.destroy()
    await tick()
    expect(focusGrid).toHaveBeenCalledTimes(gone ? 1 : 0)
  }
})

it('Escape on the File button goes back to the grid, with its menu open to the button', async () => {
  const focusGrid = vi.fn()
  mounted = mountChromePart(Chrome, {}, { actions: { focusGrid } })
  const file = mounted.target.querySelector<HTMLElement>('.ribbon-tabs [aria-haspopup="menu"]')!
  file.focus()
  click(file)
  await tick()
  expect(file.getAttribute('aria-expanded')).toBe('true')
  keydown(document.activeElement!, { key: 'Escape' })
  await tick()
  expect(file.getAttribute('aria-expanded')).toBe('false')
  expect(focusGrid).not.toHaveBeenCalled()
  keydown(file, { key: 'Escape' })
  expect(focusGrid).toHaveBeenCalledTimes(1)
})

it('a choice from a ribbon menu gives the focus to the grid', async () => {
  const focusGrid = vi.fn()
  mounted = mountChromePart(Chrome, {}, { actions: { focusGrid } })
  const { target, commands } = mounted
  const open = async (widget: string, panel: string): Promise<HTMLElement> => {
    const button = target.querySelector<HTMLElement>(`[data-command="ribbon.widget:${widget}"]`)!
    button.focus()
    click(button)
    return vi.waitFor(() => {
      const found = target.querySelector<HTMLElement>(panel)
      if (!found) throw new Error(`${widget} is not open yet.`)
      return found
    }, 15_000)
  }
  // a list puts the focus on its button, and Escape leaves it there
  let list = await open('number-format', '.menu-select-drop')
  const button = document.activeElement
  keydown(list.querySelector('button')!, { key: 'Escape' })
  await tick()
  expect(document.activeElement).toBe(button)
  expect(focusGrid).not.toHaveBeenCalled()
  list = await open('number-format', '.menu-select-drop')
  click(list.querySelector('button')!)
  await tick()
  expect(commands).toHaveLength(1)
  expect(focusGrid).toHaveBeenCalledTimes(1)
  // a colour goes away under the focus
  const palette = await open('border-color', '.sheets-color-pop')
  const colour = palette.querySelector<HTMLElement>('button:not([aria-expanded])')!
  colour.focus()
  click(colour)
  await tick()
  expect(focusGrid).toHaveBeenCalledTimes(2)
})

it('the function list of Insert Function is one Tab stop that takes the arrow keys', () => {
  mounted = mountChromePart(
    InsertFunctionDialog,
    { initialCategory: 'All' },
    { actions: { activeCell: () => 'A1', listFunctions: () => [] } },
  )
  const list = mounted.target.querySelector<HTMLElement>('[role="listbox"]')!
  expect(list.getAttribute('aria-label')).toBe('Insert Function')
  const rows = [...list.querySelectorAll<HTMLElement>('[role="option"]')]
  expect(rows.length).toBeGreaterThan(5)
  const stops = () => rows.filter((row) => row.tabIndex === 0)
  expect(stops()).toEqual([rows[0]])
  rows[0]!.focus()
  keydown(rows[0]!, { key: 'End' })
  flushSync()
  expect(stops()).toEqual([rows.at(-1)])
  keydown(rows.at(-1)!, { key: 'Enter' })
  flushSync()
  expect(rows.at(-1)!.getAttribute('aria-selected')).toBe('true')
  const description = rows.at(-1)!.querySelector('span')!
  expect(description.title).toBe(description.textContent)
})

it('the dropdowns of Insert Function, Sort and PivotTable say what they are for', () => {
  mounted = mountChromePart(
    InsertFunctionDialog,
    { initialCategory: 'All' },
    { actions: { activeCell: () => 'A1', listFunctions: () => [] } },
  )
  expect(names(mounted.target)).toEqual(['Category: All'])
  mounted.destroy()

  mounted = mountChromePart(
    SortDialog,
    {},
    { actions: { sortColumns: () => [{ colIndex: 0, label: 'Region' }] } },
  )
  const sort = names(mounted.target)
  expect(sort).toHaveLength(6)
  for (const [at, name] of sort.entries())
    expect(name).toMatch(at < 2 ? /^Sort by: / : /^Then by: /)
  mounted.destroy()

  mounted = mountChromePart(
    PivotDialog,
    {},
    {
      actions: {
        sourceRange: () => 'A1:B5',
        pivotFields: () => [{ label: 'Region', colIndex: 0 }],
      },
    },
  )
  flushSync()
  const pivot = names(mounted.target)
  expect(pivot).toContain('Level 1: Region')
  expect(pivot).toContain('Values: Region')
  expect(pivot).toContain('Use function: Sum')
  expect(pivot.filter((name) => !name?.includes(': '))).toEqual([])
})
