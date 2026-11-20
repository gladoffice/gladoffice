// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Command search in Sheets (docs/spec/command-search.md): every command of the adapter, read
// from the live ribbon registry, can be shown where it lives (its tab, its folded group, its
// menu), and showing one never runs it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommandSearchSource, SearchCommand } from '@gladoffice/ui/command-search'
import Chrome from '../src/chrome/Chrome.svelte'
import { source } from '../src/chrome/command-search'
import { loadLanguage } from '../src/chrome/i18n'
import { resolveGlobalShortcut } from '../src/renderer/global-shortcuts'
import type { SelectedChartRibbon } from '../src/chrome/types'
import { mountChromePart, type Mounted } from './chrome-harness'

const chart: SelectedChartRibbon = {
  title: 'Sales',
  convertible: 'column',
  currentType: 'column',
  canEdit: true,
  isPie: false,
  hasAxes: true,
  canLabel: true,
  seriesCount: 2,
  categoryCount: 3,
  series: [],
}

let mounted: Mounted | undefined
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  mounted?.destroy()
  mounted = undefined
  document.body.innerHTML = ''
  delete document.documentElement.dataset.gladofficeAi
  localStorage.clear()
})

function mountSheets(selectedChart: SelectedChartRibbon | null = chart) {
  mounted = mountChromePart(
    Chrome,
    {},
    { snapshot: { selectedChart, sheetHasContent: true, canSave: true } },
  )
  const header = mounted.target.querySelector<HTMLElement>('.excel-header')!
  return { header, search: source(mounted.chrome, () => header) }
}

/** closes what a reveal opened: a menu (Escape), a folded group (a press outside) */
function closeAll(element: Element) {
  element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  flushSync()
}

async function revealEach(search: CommandSearchSource, commands: readonly SearchCommand[]) {
  const missing: string[] = []
  for (const command of commands) {
    if (command.place === 'shortcut' || command.place === 'context') continue
    const element = await search.reveal(command.id)
    if (!element?.isConnected || element.getAttribute('data-command') !== command.id)
      missing.push(command.id)
    if (element) closeAll(element)
  }
  return missing
}

const aliasKeys = (): string[] =>
  [
    ...readFileSync(
      resolve(__dirname, '../../../packages/ui/src/command-search/aliases/sheets/en.ts'),
      'utf8',
    ).matchAll(/^\s+'([^']+)':/gm),
  ].map((match) => match[1]!)

describe('command search in Sheets', () => {
  it('sheets: every searchable command can be located in the UI', async () => {
    const { search } = mountSheets()
    expect(search.editor).toBe('sheets')
    const commands = await search.commands()
    expect(commands.length).toBeGreaterThan(200)
    const ids = commands.map((command) => command.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const command of commands) {
      expect(command.id, JSON.stringify(command)).toBeTruthy()
      expect(command.name, command.id).toBeTruthy()
      if (command.place !== 'shortcut' && command.place !== 'context')
        expect(command.path.length, command.id).toBeGreaterThan(0)
      else expect(command.shortcut, command.id).toBeTruthy()
    }
    // the contextual Chart Design tab, its menus' rows and the keys no control shows
    expect(ids).toContain('ribbon.chart-delete')
    expect(ids).toContain('ribbon.menu:appFreezePanes/freeze-top-row')
    expect(ids).toContain('shortcut.edit-cell')
    const missing = await revealEach(search, commands)
    expect(missing).toEqual([])
    // nothing ran
    expect(mounted!.commands).toEqual([])
    for (const key of aliasKeys()) expect(ids, key).toContain(key)
  }, 600_000)

  it('names, paths and keys come from the registry in the interface language', async () => {
    const { search } = mountSheets()
    const byId = new Map((await search.commands()).map((command) => [command.id, command]))
    expect(byId.get('ribbon.wrap')).toMatchObject({
      name: 'Wrap text',
      path: ['Home', 'Alignment'],
    })
    expect(byId.get('ribbon.cut')).toMatchObject({ name: 'Cut', place: 'ribbon' })
    expect(byId.get('ribbon.cut')!.shortcut).toBeTruthy()
    expect(byId.get('ribbon.menu:appFreezePanes/freeze-top-row')!.path).toEqual([
      'View',
      'Window',
      'Freeze Panes',
    ])
    expect(byId.get('shortcut.edit-cell')).toMatchObject({ place: 'shortcut', path: [] })
    // a menu of values is listed, its rows are not
    expect(byId.has('ribbon.menu:appSizeLabel')).toBe(true)
    expect([...byId.keys()].some((id) => id.startsWith('ribbon.menu:appSizeLabel/'))).toBe(false)
    // the search key is not a command of its own
    expect(byId.has('shortcut.command-search')).toBe(false)
  })

  it('lists Chart Design only while a chart is selected, and AI only with a provider', async () => {
    const { search } = mountSheets(null)
    const ids = (await search.commands()).map((command) => command.id)
    expect(ids).not.toContain('ribbon.chart-delete')
    expect(ids).toContain('ribbon.ai:toggle')
    document.documentElement.dataset.gladofficeAi = 'off'
    const off = (await search.commands()).map((command) => command.id)
    expect(off).not.toContain('ribbon.ai:toggle')
    expect(off.some((id) => id.startsWith('ribbon.menu:appTranslate'))).toBe(false)
  })

  it('in another language the English name is matched too', async () => {
    const { search } = mountSheets()
    await loadLanguage('de')
    mounted!.chrome.lang = 'de'
    flushSync()
    const wrap = (await search.commands()).find((command) => command.id === 'ribbon.wrap')!
    expect(wrap.name).not.toBe('Wrap text')
    expect(wrap.nameEn).toBe('Wrap text')
  })

  it('a collapsed ribbon expands and a folded group opens to show a command', async () => {
    const { header, search } = mountSheets()
    const home = header.querySelector<HTMLButtonElement>('[data-command="tab.Home"]')!
    home.click()
    flushSync()
    expect(header.classList.contains('ribbon-collapsed')).toBe(true)
    const freeze = await search.reveal('ribbon.menu:appFreezePanes/freeze-top-row')
    expect(header.classList.contains('ribbon-collapsed')).toBe(false)
    expect(freeze?.getAttribute('data-command')).toBe('ribbon.menu:appFreezePanes/freeze-top-row')
    closeAll(freeze!)

    // fold every group of Home: jsdom has no layout, so the band reports it never fits
    const band = header.querySelector<HTMLElement>('.ribbon')!
    Object.defineProperty(band, 'clientWidth', { configurable: true, get: () => 10 })
    Object.defineProperty(band, 'scrollWidth', { configurable: true, get: () => 1000 })
    // another tab refits the band; showing Bold switches back to Home, whose groups fold
    header.querySelector<HTMLButtonElement>('[data-command="tab.Insert"]')!.click()
    flushSync()
    for (let i = 0; i < 60; i++) await tick()
    expect(band.querySelector('.ribbon-group.folded')).not.toBeNull()
    const bold = await search.reveal('ribbon.bold')
    expect(bold?.getAttribute('data-command')).toBe('ribbon.bold')
    expect(bold?.closest('.ribbon-group-pop')).not.toBeNull()
    expect(mounted!.commands).toEqual([])
  })

  it('the quick-access button finds a command and Enter shows it without running it', async () => {
    const { header } = mountSheets()
    header.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!.click()
    const field = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>('.gladoffice-command-search-field')
      if (!found) throw new Error('the search has not opened')
      return found
    }, 20_000)
    field.value = 'freeze top'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(
      () =>
        expect(document.activeElement?.getAttribute('data-command')).toBe(
          'ribbon.menu:appFreezePanes/freeze-top-row',
        ),
      { timeout: 10_000 },
    )
    expect(mounted!.commands).toEqual([])
  }, 60_000)

  it("Sheets' own keys leave Alt+Q and Control-Command-U to the search", () => {
    // quick access takes the key on window capture (QuickAccess.svelte); Sheets' tables never
    // claim it, on the grid, in a cell or on either platform
    for (const isMac of [false, true])
      for (const cellEditing of [false, true])
        for (const event of [
          { code: 'KeyQ', altKey: true, ctrlKey: false, metaKey: false },
          { code: 'KeyU', altKey: false, ctrlKey: true, metaKey: true },
        ])
          expect(
            resolveGlobalShortcut(
              { ...event, shiftKey: false, defaultPrevented: false },
              {
                isMac,
                inApp: false,
                modalOpen: false,
                cellEditing,
                gridTarget: true,
                formulaBarTarget: true,
              },
            ),
          ).toBeNull()
  })

  it('sheets: the commands Run can activate', async () => {
    const { search } = mountSheets()
    const commands = await search.commands()
    const direct = commands.filter((command) => command.direct).map((command) => command.id)
    if (process.env.DUMP_DIRECT)
      (await import('node:fs')).writeFileSync(
        process.env.DUMP_DIRECT,
        JSON.stringify(direct.sort()),
      )
    expect(direct.sort()).toEqual([...DIRECT].sort())
    for (const id of direct) {
      const element = await search.reveal(id)
      expect(
        element?.matches('button, [role^="menuitem"], [role="option"], a, input[type="checkbox"]'),
        id,
      ).toBe(true)
      closeAll(element!)
    }
    expect(mounted!.commands).toEqual([])
  }, 600_000)
})

/** Run clicks these controls (docs/spec/command-search.md, Run): commands, not pickers. */
const DIRECT: readonly string[] = []
