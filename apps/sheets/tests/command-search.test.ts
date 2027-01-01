// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Command search in Sheets (docs/spec/command-search.md): every command of the adapter, read
// from the live ribbon registry, can be shown where it lives (its tab, its folded group, its
// menu), and showing one never runs it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type CommandSearchSource, type SearchCommand } from '@gladoffice/ui/command-search'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../packages/ui/tests/command-guard'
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

// the search draws every ribbon tab off screen when it opens, slow in jsdom
vi.setConfig({ testTimeout: 300_000 })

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
  localStorage.clear()
})

async function mountSheets(selectedChart: SelectedChartRibbon | null = chart) {
  mounted = mountChromePart(Chrome, {}, { snapshot: { selectedChart, canSave: true } })
  const header = mounted.target.querySelector<HTMLElement>('.excel-header')!
  return { header, search: await source(mounted.chrome, () => header) }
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

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = [
  {
    selector: '.menu-select-caret, .color-tool-caret',
    reason: 'the arrow of a value picker (font size, a colour): its value is chosen in place',
  },
  {
    selector: '.view-switch .view-btn',
    reason:
      'the status bar’s second control for View › Normal and Page Break Preview, which the search lists from the ribbon registry',
  },
]

describe('command search in Sheets', () => {
  it('sheets: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails,
    // on every ribbon tab the Chrome can show (with a chart selected, its contextual tab too)
    await mountSheets()
    const root = mounted!.target
    const tabs = [...root.querySelectorAll<HTMLElement>('.gladoffice-ribbon-tab')]
    expect(tabs.length).toBeGreaterThan(3)
    for (const tab of tabs) {
      tab.click()
      flushSync()
      await tick()
      expect(commandlessControls(root, GUARD_ALLOW), tab.textContent ?? '').toEqual([])
    }
  })

  it('sheets: every searchable command can be located in the UI', async () => {
    const { search } = await mountSheets()
    expect(search.editor).toBe('sheets')
    const commands = await search.commands()
    // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
    expectRanksFirst(commands, 'Freeze Top Row', 'ribbon.menu:appFreezePanes/freeze-top-row')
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
    const { search } = await mountSheets()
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
    const { header, search } = await mountSheets(null)
    mounted!.chrome.aiAvailable = true
    const ids = (await search.commands()).map((command) => command.id)
    expect(ids).not.toContain('ribbon.chart-delete')
    expect(ids.some((id) => id.startsWith('ribbon.menu:appTranslate'))).toBe(true)
    // Home has no AI group: the shell's AI button opens the panel
    expect(ids.some((id) => id.startsWith('ribbon.ai:'))).toBe(false)
    mounted!.chrome.aiAvailable = false
    header.querySelector<HTMLButtonElement>('[data-command="tab.Insert"]')!.click()
    flushSync()
    const off = (await search.commands()).map((command) => command.id)
    // the device translates a workbook without one (docs/spec/translate-offline.md)
    expect(off).toContain('ribbon.menu:appTranslate')
    header.querySelector<HTMLButtonElement>('[data-command="tab.Review"]')!.click()
    flushSync()
    expect(header.querySelector('[data-tip="Translate document…"]')).toBeTruthy()
    expect(header.querySelector('[data-tip="Translate the selection with AI"]')).toBeNull()
  })

  it('Translate waits for a provider in a build without the translate pack', async () => {
    vi.stubGlobal('__GLADOFFICE_TRANSLATE__', 'off')
    try {
      const { search } = await mountSheets(null)
      mounted!.chrome.aiAvailable = false
      flushSync()
      const ids = (await search.commands()).map((command) => command.id)
      expect(ids.some((id) => id.startsWith('ribbon.menu:appTranslate'))).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('in another language the English name is matched too', async () => {
    const { header } = await mountSheets()
    await loadLanguage('de')
    mounted!.chrome.lang = 'de'
    mounted!.chrome.aiAvailable = true
    flushSync()
    // the search reads the adapter afresh each time it opens
    const search = await source(mounted!.chrome, () => header)
    const commands = await search.commands()
    expect(commands.find((command) => command.id === 'ribbon.menu:appTranslate')?.nameEn).toBe(
      'Translate',
    )
    const wrap = commands.find((command) => command.id === 'ribbon.wrap')!
    expect(wrap.name).not.toBe('Wrap text')
    expect(wrap.nameEn).toBe('Wrap text')
  })

  it('a collapsed ribbon expands and a folded group opens to show a command', async () => {
    const { header, search } = await mountSheets()
    const home = header.querySelector<HTMLButtonElement>('[data-command="tab.Home"]')!
    home.click()
    flushSync()
    expect(header.classList.contains('ribbon-collapsed')).toBe(true)
    await search.commands()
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
    await search.commands()
    const bold = await search.reveal('ribbon.bold')
    expect(bold?.getAttribute('data-command')).toBe('ribbon.bold')
    expect(bold?.closest('.ribbon-group-pop')).not.toBeNull()
    expect(mounted!.commands).toEqual([])
  })

  it('the quick-access button finds a command and Enter shows it without running it', async () => {
    const { header } = await mountSheets()
    header.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!.click()
    const field = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>(
        '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
      )
      if (!found) throw new Error('the search has not opened')
      return found
    }, 120_000)
    field.value = 'freeze top'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(
      () =>
        expect(document.activeElement?.getAttribute('data-command')).toBe(
          'ribbon.menu:appFreezePanes/freeze-top-row',
        ),
      { timeout: 60_000 },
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
    const { search } = await mountSheets()
    const commands = await search.commands()
    const direct = commands.filter((command) => command.direct).map((command) => command.id)
    if (process.env.DUMP_DIRECT)
      (await import('node:fs')).writeFileSync(
        process.env.DUMP_DIRECT,
        JSON.stringify(direct.sort()),
      )
    expect(direct.sort()).toEqual([...DIRECT].sort())
    for (const id of direct) {
      // a control drawn when the search opened may be on another tab now: read afresh, as the
      // next search would
      let element = await search.reveal(id)
      if (!element) {
        await search.commands()
        element = await search.reveal(id)
      }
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
const DIRECT: readonly string[] = [
  'ribbon.align:center',
  'ribbon.align:left',
  'ribbon.align:right',
  'ribbon.allow-edit-ranges-open',
  'ribbon.bold',
  'ribbon.calculate-now',
  'ribbon.calculate-sheet',
  'ribbon.cf-open',
  'ribbon.chart-format-pane',
  'ribbon.chart-select-data',
  'ribbon.chart-switch-row-col',
  'ribbon.chart-type-area',
  'ribbon.chart-type-bar',
  'ribbon.chart-type-column',
  'ribbon.chart-type-doughnut',
  'ribbon.chart-type-line',
  'ribbon.chart-type-pie',
  'ribbon.check-accessibility',
  'ribbon.consolidate-open',
  'ribbon.copy',
  'ribbon.csv-reopen-open',
  'ribbon.cut',
  'ribbon.decimal-dec',
  'ribbon.decimal-inc',
  'ribbon.delete-cells',
  'ribbon.dv-open',
  'ribbon.error-checking',
  'ribbon.filter-advanced',
  'ribbon.filter-reapply',
  'ribbon.filter-toggle',
  'ribbon.find',
  'ribbon.flash-fill',
  'ribbon.font-size-step:-1',
  'ribbon.font-size-step:1',
  'ribbon.format-as-table',
  'ribbon.format-cells',
  'ribbon.format-painter',
  'ribbon.format:0%',
  'ribbon.format:_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)',
  'ribbon.format:_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)',
  'ribbon.goto-open',
  'ribbon.header-footer-open',
  'ribbon.import-csv',
  'ribbon.insert-cells',
  'ribbon.insert-chart:area',
  'ribbon.insert-chart:bar',
  'ribbon.insert-chart:column',
  'ribbon.insert-chart:combo',
  'ribbon.insert-chart:doughnut',
  'ribbon.insert-chart:line',
  'ribbon.insert-chart:pie',
  'ribbon.insert-chart:radar',
  'ribbon.insert-chart:scatter',
  'ribbon.insert-chart-video',
  'ribbon.insert-checkbox',
  'ribbon.insert-col-here',
  'ribbon.insert-equation',
  'ribbon.insert-function-open',
  'ribbon.insert-function-open:All',
  'ribbon.insert-function-open:Date & Time',
  'ribbon.insert-function-open:Financial',
  'ribbon.insert-function-open:Logical',
  'ribbon.insert-function-open:Lookup',
  'ribbon.insert-function-open:Math',
  'ribbon.insert-function-open:Text',
  'ribbon.insert-icons',
  'ribbon.insert-picture',
  'ribbon.insert-row-here',
  'ribbon.insert-screenshot',
  'ribbon.insert-symbol',
  'ribbon.insert-textbox',
  'ribbon.italic',
  'ribbon.link-open',
  'ribbon.menu:appAddChartElement/chart-element-axis-cat',
  'ribbon.menu:appAddChartElement/chart-element-axis-val',
  'ribbon.menu:appAddChartElement/chart-element-title',
  'ribbon.menu:appAddChartElement/chart-labels:none',
  'ribbon.menu:appAddChartElement/chart-labels:value',
  'ribbon.menu:appAddChartElement/chart-legend:bottom',
  'ribbon.menu:appAddChartElement/chart-legend:left',
  'ribbon.menu:appAddChartElement/chart-legend:none',
  'ribbon.menu:appAddChartElement/chart-legend:right',
  'ribbon.menu:appAddChartElement/chart-legend:top',
  'ribbon.menu:appAutoSum/AVERAGE',
  'ribbon.menu:appAutoSum/COUNT',
  'ribbon.menu:appAutoSum/MAX',
  'ribbon.menu:appAutoSum/MIN',
  'ribbon.menu:appAutoSum/SUM',
  'ribbon.menu:appAutoSum:formulas/AVERAGE',
  'ribbon.menu:appAutoSum:formulas/COUNT',
  'ribbon.menu:appAutoSum:formulas/MAX',
  'ribbon.menu:appAutoSum:formulas/MIN',
  'ribbon.menu:appAutoSum:formulas/SUM',
  'ribbon.menu:appBorders/all',
  'ribbon.menu:appBorders/bottom',
  'ribbon.menu:appBorders/left',
  'ribbon.menu:appBorders/none',
  'ribbon.menu:appBorders/outer',
  'ribbon.menu:appBorders/right',
  'ribbon.menu:appBorders/thick-outer',
  'ribbon.menu:appBorders/top',
  'ribbon.menu:appBreaks/page-layout:breaks:insert',
  'ribbon.menu:appCalculationOptions/calc-mode:auto',
  'ribbon.menu:appCalculationOptions/calc-mode:manual',
  'ribbon.menu:appCreateFromSelection/create-names:left',
  'ribbon.menu:appCreateFromSelection/create-names:top',
  'ribbon.menu:appFillMenu/down',
  'ribbon.menu:appFillMenu/right',
  'ribbon.menu:appFormatMenu/autofit-col-width',
  'ribbon.menu:appFormatMenu/autofit-row-height',
  'ribbon.menu:appFormatMenu/col-width-open',
  'ribbon.menu:appFormatMenu/row-height-open',
  'ribbon.menu:appFreezePanes/freeze-first-col',
  'ribbon.menu:appFreezePanes/freeze-here',
  'ribbon.menu:appFreezePanes/freeze-top-row',
  'ribbon.menu:appFreezePanes/unfreeze',
  'ribbon.menu:appGroupSortFilter/filter-reapply',
  'ribbon.menu:appGroupSortFilter/filter-toggle',
  'ribbon.menu:appGroupSortFilter/sort-custom-open',
  'ribbon.menu:appGroupSortFilter/sort:asc',
  'ribbon.menu:appGroupSortFilter/sort:desc',
  'ribbon.menu:appGroupSparklines/sparkline:column',
  'ribbon.menu:appGroupSparklines/sparkline:line',
  'ribbon.menu:appGroupSparklines/sparkline:stacked',
  'ribbon.menu:appGroupingBtn/chart-grouping:clustered',
  'ribbon.menu:appGroupingBtn/chart-grouping:percentStacked',
  'ribbon.menu:appGroupingBtn/chart-grouping:stacked',
  'ribbon.menu:appMargins/page-layout:margins:narrow',
  'ribbon.menu:appMargins/page-layout:margins:normal',
  'ribbon.menu:appMargins/page-layout:margins:wide',
  'ribbon.menu:appMergeCells/across',
  'ribbon.menu:appMergeCells/cells',
  'ribbon.menu:appMergeCells/center',
  'ribbon.menu:appMergeCells/unmerge',
  'ribbon.menu:appOrientationLabel/page-layout:orientation:landscape',
  'ribbon.menu:appOrientationLabel/page-layout:orientation:portrait',
  'ribbon.menu:appOutlineGroup/outline-group:cols',
  'ribbon.menu:appOutlineGroup/outline-group:rows',
  'ribbon.menu:appOutlineGroup/outline-hide-detail:cols',
  'ribbon.menu:appOutlineGroup/outline-hide-detail:rows',
  'ribbon.menu:appOutlineUngroup/outline-show-detail:cols',
  'ribbon.menu:appOutlineUngroup/outline-show-detail:rows',
  'ribbon.menu:appOutlineUngroup/outline-ungroup:cols',
  'ribbon.menu:appOutlineUngroup/outline-ungroup:rows',
  'ribbon.menu:appPasteSpecial/paste-special:besides-border',
  'ribbon.menu:appPasteSpecial/paste-special:col-width',
  'ribbon.menu:appPasteSpecial/paste-special:format',
  'ribbon.menu:appPasteSpecial/paste-special:formula',
  'ribbon.menu:appPasteSpecial/paste-special:value',
  'ribbon.menu:appPivotChart/insert-pivot-chart:bar',
  'ribbon.menu:appPivotChart/insert-pivot-chart:column',
  'ribbon.menu:appPivotChart/insert-pivot-chart:doughnut',
  'ribbon.menu:appPivotChart/insert-pivot-chart:line',
  'ribbon.menu:appPivotChart/insert-pivot-chart:pie',
  'ribbon.menu:appPivotChart/insert-pivot-chart:radar',
  'ribbon.menu:appPrintArea/page-layout:print-area:set',
  'ribbon.menu:appPrintTitlesLabel/page-layout:print-titles:first-row',
  'ribbon.menu:appPrintTitlesLabel/page-layout:print-titles:selection',
  'ribbon.menu:appSort/sort-custom-open',
  'ribbon.menu:appSort/sort:asc',
  'ribbon.menu:appSort/sort:desc',
  'ribbon.menu:appTextToColumns/text-to-columns:1',
  'ribbon.menu:appTextToColumns/text-to-columns:2',
  'ribbon.menu:appTextToColumns/text-to-columns:4',
  'ribbon.menu:appTextToColumns/text-to-columns:8',
  'ribbon.menu:appWhatIfAnalysis/goal-seek-open',
  'ribbon.menu:dlgFcOrientation/-45',
  'ribbon.menu:dlgFcOrientation/-90',
  'ribbon.menu:dlgFcOrientation/0',
  'ribbon.menu:dlgFcOrientation/45',
  'ribbon.menu:dlgFcOrientation/90',
  'ribbon.menu:dlgFcOrientation/vertical',
  'ribbon.merge-workbooks',
  'ribbon.name-manager-open',
  'ribbon.name-manager-open:define',
  'ribbon.note-next',
  'ribbon.note-open',
  'ribbon.note-open:insert',
  'ribbon.note-open:notes',
  'ribbon.note-prev',
  'ribbon.note-show-toggle',
  'ribbon.page-layout:print-gridlines',
  'ribbon.page-layout:print-headings',
  'ribbon.paste',
  'ribbon.pivot-edit',
  'ribbon.pivot-open',
  'ribbon.pivot-open:data',
  'ribbon.pivot-refresh',
  'ribbon.recommended-charts-open',
  'ribbon.refresh-all',
  'ribbon.remove-duplicates-open',
  'ribbon.replace',
  'ribbon.sheet-protect',
  'ribbon.slicer-open',
  'ribbon.strike',
  'ribbon.subtotal-open',
  'ribbon.timeline-open',
  'ribbon.toggle-cross-highlight',
  'ribbon.toggle-formula-bar',
  'ribbon.toggle-gridlines',
  'ribbon.toggle-gridlines:sheet-options',
  'ribbon.toggle-headings',
  'ribbon.toggle-headings:sheet-options',
  'ribbon.toggle-show-formulas',
  'ribbon.trace-dependents',
  'ribbon.trace-precedents',
  'ribbon.underline',
  'ribbon.underline:double',
  'ribbon.valign:bottom',
  'ribbon.valign:middle',
  'ribbon.valign:top',
  'ribbon.view:normal',
  'ribbon.view:page-break-preview',
  'ribbon.watch-window',
  'ribbon.widget:fill-color',
  'ribbon.widget:font-color',
  'ribbon.workbook-protect',
  'ribbon.workbook-statistics',
  'ribbon.wrap',
  'ribbon.zoom-reset',
  'ribbon.zoom-to-selection',
]
