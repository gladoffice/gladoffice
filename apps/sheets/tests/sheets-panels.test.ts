// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The floating panels of the Svelte chrome (editors.md, Sheets chrome, Floating panels).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { flushSync } from 'svelte'
import { BehaviorSubject } from 'rxjs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createInitFindReplaceState,
  FindBy,
  FindDirection,
  FindScope,
  type IFindReplaceState,
} from '@univerjs/find-replace'
import {
  comboSeriesSetDefaults,
  type ChartVisualState,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { SheetFinding } from '@gladoffice/sheets-core/accessibility'
import { accessibilityText } from '@gladoffice/ui/svelte/accessibility-strings'
import { seriesReplaceable } from '@gladoffice/sheets-core/chart-series'
import { applyChartEdit } from '@gladoffice/xlsx-gateway/gateway/xlsx-chart'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import ChartFormatPane from '../src/chrome/panels/ChartFormatPane.svelte'
import FindReplacePanel from '../src/chrome/panels/FindReplacePanel.svelte'
import Panels from '../src/chrome/panels/Panels.svelte'
import SelectDataDialog from '../src/chrome/panels/SelectDataDialog.svelte'
import SlicerPanels from '../src/chrome/panels/SlicerPanels.svelte'
import TimelinePanels from '../src/chrome/panels/TimelinePanels.svelte'
import AccessibilityWindow from '../src/chrome/panels/AccessibilityWindow.svelte'
import WatchWindow from '../src/chrome/panels/WatchWindow.svelte'
import type { ChartPanelState, SlicerUiState, TimelineUiState } from '../src/renderer/panel-models'
import { translateSheets, type StringKey } from '../src/renderer/i18n/strings'
import { click, dialogCard, keydown, mountChromePart, type Mounted } from './chrome-harness'

const en = (key: StringKey, params?: Record<string, string | number>): string =>
  translateSheets('en', key, params)

/** pivot-timeline's MonthKey: months counted from year 0 */
const monthKey = (year: number, month: number): number => year * 12 + month - 1

let mounted: Mounted | null = null

beforeEach(() => localStorage.clear())
afterEach(() => {
  mounted?.destroy()
  mounted = null
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const button = (root: ParentNode, name: string): HTMLButtonElement => {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) =>
      candidate.getAttribute('aria-label') === name || candidate.textContent?.trim() === name,
  )
  if (!found) throw new Error(`no button ${name}`)
  return found
}

const type = (input: HTMLInputElement, value: string): void => {
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}

const blur = (input: HTMLInputElement): void => {
  input.dispatchEvent(new FocusEvent('blur'))
  flushSync()
}

/** the matches of "al" on the active sheet, and on the workbook's other sheet */
const sheetMatches = [
  { unitId: 'book', range: { subUnitId: 's1', range: rangeAt(1, 0) }, matchedText: 'alpha' },
  { unitId: 'book', range: { subUnitId: 's1', range: rangeAt(4, 2) }, matchedText: 'alps' },
]
const otherSheetMatches = [
  { unitId: 'book', range: { subUnitId: 's2', range: rangeAt(0, 1) }, matchedText: 'alpine' },
]

/** Univer's find service as the panel uses it: observable state plus the session calls. */
function fakeFindService() {
  let revealed = false
  let replaceRevealed = false
  let state: IFindReplaceState = createInitFindReplaceState()
  const state$ = new BehaviorSubject(state)
  const change = (patch: Partial<IFindReplaceState>): void => {
    state = { ...state, ...patch }
    state$.next(state)
  }
  const replaceables$ = new BehaviorSubject<unknown[]>([])
  const service = {
    state$,
    currentMatch$: new BehaviorSubject<unknown>(null),
    replaceables$,
    get revealed() {
      return revealed
    },
    get replaceRevealed() {
      return replaceRevealed
    },
    _model: { _matches: [...sheetMatches] },
    _toggleRevealReplace: (next: boolean) => void (replaceRevealed = next),
    _state: { changeState: (patch: Partial<IFindReplaceState>) => change(patch) },
    reveal(): void {
      revealed = true
      change({ revealed: true })
    },
    hide(): void {
      revealed = false
      replaceRevealed = false
      change({ revealed: false, replaceRevealed: false })
    },
    changeInputtingFindString: vi.fn((value: string) => change({ inputtingFindString: value })),
    changeFindString: vi.fn((value: string) => change({ findString: value })),
    find: vi.fn(() => {
      change({ matchesCount: 2, matchesPosition: 1, findCompleted: true })
      replaceables$.next([{}, {}])
    }),
    moveToNextMatch: vi.fn(),
    moveToPreviousMatch: vi.fn(),
    revealReplace: vi.fn(() => {
      replaceRevealed = true
      change({ replaceRevealed: true, inputtingFindString: state.findString })
    }),
    getFindString: () => state.findString,
    changeReplaceString: vi.fn((value: string) => change({ replaceString: value })),
    replace: vi.fn(() => Promise.resolve(true)),
    replaceAll: vi.fn(() => Promise.resolve({ success: 2, failure: 0 })),
    // as Univer's service: an option goes into the state and the search runs again over the
    // sheet, or over every sheet of the workbook
    changeFindScope: vi.fn((scope: FindScope) => {
      service._model._matches =
        scope === FindScope.UNIT ? [...sheetMatches, ...otherSheetMatches] : [...sheetMatches]
      change({
        findScope: scope,
        matchesCount: service._model._matches.length,
        matchesPosition: 1,
        findCompleted: true,
      })
    }),
    changeFindDirection: vi.fn((findDirection: FindDirection) => change({ findDirection })),
    changeFindBy: vi.fn((findBy: FindBy) => change({ findBy })),
    changeCaseSensitive: vi.fn(),
    changeMatchesTheWholeCell: vi.fn(),
  }
  return service
}

function rangeAt(row: number, column: number) {
  return { startRow: row, startColumn: column, endRow: row, endColumn: column }
}

const workbook = {
  getUnitId: () => 'book',
  getSheetBySheetId: (id: string) =>
    id === 's1' ? { getName: () => 'Data' } : id === 's2' ? { getName: () => 'Plan' } : null,
}

describe('Find and Replace', () => {
  it('Find and Replace steps through matches, lists them and replaces from the Replace tab', async () => {
    vi.useFakeTimers()
    const service = fakeFindService()
    const jumpToRange = vi.fn()
    const closeFindReplace = vi.fn()
    mounted = mountChromePart(
      FindReplacePanel,
      { service: service as never },
      {
        actions: {
          registerFindContainer: () => () => {},
          findWorkbook: () => workbook as never,
          jumpToRange,
          closeFindReplace,
        },
      },
    )
    expect(mounted.target.querySelector('.find-replace-panel')).toBeNull()
    service.reveal()
    flushSync()
    const panel = mounted.target.querySelector<HTMLElement>('.find-replace-panel')!
    expect(panel.getAttribute('aria-label')).toBe(en('dlgFrTitle'))
    const query = panel.querySelector<HTMLInputElement>('input[list="fr-find-history"]')!
    expect(document.activeElement).toBe(query)

    // the Find tab searches as you type, after a pause
    type(query, 'al')
    expect(service.changeInputtingFindString).toHaveBeenLastCalledWith('al')
    expect(service.changeFindString).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    flushSync()
    expect(service.changeFindString).toHaveBeenLastCalledWith('al')
    service.find()
    flushSync()
    expect(panel.querySelector('.fr-status')!.textContent).toBe(
      en('dlgFrMatches', { position: '1', count: '2' }),
    )

    // Enter steps forward, Shift+Enter back
    keydown(query, { key: 'Enter' })
    expect(service.moveToNextMatch).toHaveBeenCalledTimes(1)
    keydown(query, { key: 'Enter', shiftKey: true })
    expect(service.moveToPreviousMatch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem('gladoffice.sheets.findHistory')!)).toEqual(['al'])

    // Find All lists the matches; a row selects its cell
    click(button(panel, en('dlgFrFindAll')))
    const rows = panel.querySelectorAll('.fr-results tbody tr')
    expect([...rows].map((row) => row.textContent)).toEqual(['DataA2alpha', 'DataC5alps'])
    click(rows[1]!)
    expect(jumpToRange).toHaveBeenCalledWith('s1', rangeAt(4, 2))
    expect(panel.querySelector('.fr-results-count')!.textContent).toBe(
      en('dlgFrResultsCount', { count: '2' }),
    )

    // the Replace tab adds the replacement and its buttons
    click(button(panel, en('dlgFrTabReplace')))
    expect(service.revealReplace).toHaveBeenCalled()
    const replacement = panel.querySelector<HTMLInputElement>('input[list="fr-replace-history"]')!
    type(replacement, 'beta')
    expect(service.changeReplaceString).toHaveBeenLastCalledWith('beta')
    click(button(panel, en('dlgFrReplaceAll')))
    expect(service.replaceAll).toHaveBeenCalled()
    await vi.waitFor(() => {
      flushSync()
      expect(panel.querySelector('.fr-status')!.textContent).toBe(
        en('dlgFrReplacedAll', { count: '2' }),
      )
    })
    expect(JSON.parse(localStorage.getItem('gladoffice.sheets.replaceHistory')!)).toEqual(['beta'])

    // back to Find leaves replace mode; Escape closes
    click(button(panel, en('dlgFrTabFind')))
    expect(panel.querySelector('input[list="fr-replace-history"]')).toBeNull()
    keydown(query, { key: 'Escape' })
    expect(closeFindReplace).toHaveBeenCalledTimes(1)
  })

  it('Find and Replace options are the shared Select: Workbook finds the other sheet too', () => {
    const service = fakeFindService()
    mounted = mountChromePart(
      FindReplacePanel,
      { service: service as never },
      {
        actions: {
          registerFindContainer: () => () => {},
          findWorkbook: () => workbook as never,
          jumpToRange: vi.fn(),
        },
      },
    )
    service.reveal()
    flushSync()
    const panel = mounted.target.querySelector<HTMLElement>('.find-replace-panel')!
    const field = (name: StringKey) =>
      panel.querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="${en(name)}"]`)!
    const pick = (name: StringKey, value: string) => {
      click(field(name))
      click(panel.querySelector<HTMLElement>(`[role="option"][data-value="${value}"]`)!)
    }
    type(panel.querySelector<HTMLInputElement>('input[list="fr-find-history"]')!, 'al')
    service.find()
    flushSync()
    click(button(panel, en('dlgFrFindAll')))
    const sheets = () =>
      [...panel.querySelectorAll('.fr-results tbody tr td:first-child')].map((cell) =>
        cell.textContent?.trim(),
      )
    expect(sheets()).toEqual(['Data', 'Data'])

    // Within: Workbook searches every sheet, and the results list the other sheet's match
    pick('dlgFrScope', FindScope.UNIT)
    expect(field('dlgFrScope').textContent?.trim()).toBe(en('dlgFrScopeWorkbook'))
    expect(panel.querySelector('.fr-status')!.textContent).toBe(
      en('dlgFrMatches', { position: '1', count: '3' }),
    )
    expect(sheets()).toEqual(['Data', 'Data', 'Plan'])
    // back to Sheet: the other sheet drops out again
    pick('dlgFrScope', FindScope.SUBUNIT)
    expect(sheets()).toEqual(['Data', 'Data'])

    // Search and Look in show the state the service keeps
    pick('dlgFrOrder', FindDirection.COLUMN)
    expect(field('dlgFrOrder').textContent?.trim()).toBe(en('dlgFrOrderColumn'))
    pick('dlgFrLookIn', FindBy.FORMULA)
    expect(field('dlgFrLookIn').textContent?.trim()).toBe(en('dlgFrLookInFormula'))
  })

  it('Find and Replace registers its panel with Univer only while revealed', () => {
    const service = fakeFindService()
    const unregister = vi.fn()
    const registerFindContainer = vi.fn((_element: HTMLElement) => unregister)
    mounted = mountChromePart(
      FindReplacePanel,
      { service: service as never },
      { actions: { registerFindContainer } },
    )
    expect(registerFindContainer).not.toHaveBeenCalled()
    service.reveal()
    flushSync()
    expect(registerFindContainer).toHaveBeenCalledWith(
      mounted.target.querySelector('.find-replace-panel'),
    )
    service.hide()
    flushSync()
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(mounted.target.querySelector('.find-replace-panel')).toBeNull()
  })
})

describe('Watch Window', () => {
  it('the Watch Window lists watched cells and refreshes their values', () => {
    vi.useFakeTimers()
    let value = '5'
    const actions = {
      resolveWatch: vi.fn((cell: { sheetId: string }) =>
        cell.sheetId === 's1' ? { sheetName: 'Data', value, formula: '=B1' } : null,
      ),
      addWatchSelection: vi.fn(),
      removeWatch: vi.fn(),
      closeWatch: vi.fn(),
      focusGrid: vi.fn(),
    }
    mounted = mountChromePart(
      WatchWindow,
      {
        cells: [
          { sheetId: 's1', row: 0, column: 0 },
          { sheetId: 'gone', row: 2, column: 1 },
        ],
      },
      { actions },
    )
    const panel = mounted.target.querySelector<HTMLElement>('.watch-window')!
    expect(panel.getAttribute('aria-label')).toBe(en('appWatchWindow'))
    const rows = () => [...panel.querySelectorAll('tbody tr')]
    expect(
      rows().map((row) => [...row.querySelectorAll('td')].map((td) => td.textContent)),
    ).toEqual([
      ['Data', 'A1', '5', '=B1', '✕'],
      ['—', 'B3', '', '', '✕'],
    ])
    expect(rows()[1]!.classList.contains('watch-gone')).toBe(true)
    value = '6'
    vi.advanceTimersByTime(800)
    flushSync()
    expect(rows()[0]!.querySelectorAll('td')[2]!.textContent).toBe('6')

    click(button(panel, en('appWatchAdd')))
    expect(actions.addWatchSelection).toHaveBeenCalled()
    click(rows()[1]!.querySelector('.watch-remove')!)
    expect(actions.removeWatch).toHaveBeenCalledWith('gone:2:1')
    click(panel.querySelector('.watch-close')!)
    expect(actions.closeWatch).toHaveBeenCalled()
  })

  it('an empty Watch Window says so', () => {
    mounted = mountChromePart(WatchWindow, { cells: [] }, { actions: { resolveWatch: () => null } })
    expect(mounted.target.querySelector('.watch-empty')!.textContent).toBe(en('appWatchEmpty'))
  })
})

describe('Check Accessibility', () => {
  it('lists what it finds, goes there, describes a picture and follows the workbook', async () => {
    vi.useFakeTimers()
    const area = { startRow: 1, startColumn: 1, endRow: 4, endColumn: 4 }
    const name: SheetFinding = { rule: 'sheet_name', sheetId: 's1', sheet: 'Sheet1', message: '' }
    let found: SheetFinding[] = [
      name,
      { ...name, rule: 'missing_alt_text', area, visualId: 'photo' },
    ]
    const actions = {
      accessibilityFindings: vi.fn(async () => found),
      jumpToRange: vi.fn(),
      setAltText: vi.fn(() => void (found = [name])),
      closeAccessibility: vi.fn(),
    }
    mounted = mountChromePart(AccessibilityWindow, {}, { actions })
    const settle = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms)
      flushSync()
    }
    await settle(0)
    const panel = mounted.target.querySelector<HTMLElement>('.accessibility-window')!
    expect(panel.textContent).toContain('Sheet1!B2')
    click([...panel.querySelectorAll('button')].find((b) => b.textContent!.includes('Sheet1!B2'))!)
    expect(actions.jumpToRange).toHaveBeenCalledWith('s1', {
      startRow: 1,
      startColumn: 1,
      endRow: 1,
      endColumn: 1,
    })
    const input = panel.querySelector<HTMLInputElement>('input, textarea')!
    input.value = ' A lake '
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(button(panel, accessibilityText('en', 'save')))
    expect(actions.setAltText).toHaveBeenCalledWith('photo', 'A lake')
    await settle(800)
    expect(panel.textContent).not.toContain('Sheet1!B2')
    keydown(panel, { key: 'Escape' })
    expect(actions.closeAccessibility).toHaveBeenCalled()
  })
})

const slicer: SlicerUiState = {
  id: 'slicer-1',
  sheetId: 's1',
  pivotPath: 'xl/pivotTables/pivotTable1.xml',
  field: 0,
  fieldName: 'Region',
  members: [
    { member: 0, label: 'East' },
    { member: 1, label: 'West' },
  ],
  selected: [0],
}

describe('slicers and timelines', () => {
  it('a slicer toggles members, selects all and is removed from its panel', () => {
    const actions = {
      toggleSlicerMember: vi.fn(),
      selectAllSlicer: vi.fn(),
      removeSlicer: vi.fn(),
    }
    mounted = mountChromePart(SlicerPanels, { slicers: [slicer] }, { actions })
    const panel = mounted.target.querySelector<HTMLElement>('.slicer-panel')!
    expect(panel.getAttribute('aria-label')).toBe(en('dlgSlicerAria', { name: 'Region' }))
    const members = [...panel.querySelectorAll<HTMLButtonElement>('.slicer-member')]
    expect(members.map((member) => member.classList.contains('selected'))).toEqual([true, false])
    click(members[1]!)
    expect(actions.toggleSlicerMember).toHaveBeenCalledWith('slicer-1', 1)
    const clear = button(panel, en('dlgSlicerClear'))
    expect(clear.disabled).toBe(false)
    click(clear)
    expect(actions.selectAllSlicer).toHaveBeenCalledWith('slicer-1')
    click(button(panel, en('dlgSlicerRemove')))
    expect(actions.removeSlicer).toHaveBeenCalledWith('slicer-1')
  })

  it('an unfiltered slicer has nothing to clear', () => {
    mounted = mountChromePart(SlicerPanels, { slicers: [{ ...slicer, selected: [0, 1] }] })
    expect(button(mounted.target, en('dlgSlicerClear')).disabled).toBe(true)
  })

  it('a timeline selects a month and Shift extends the range', () => {
    const timeline: TimelineUiState = {
      id: 'timeline-1',
      sheetId: 's1',
      pivotPath: 'xl/pivotTables/pivotTable1.xml',
      field: 1,
      fieldName: 'Date',
      members: [],
      minMonth: monthKey(2025, 11),
      maxMonth: monthKey(2026, 2),
      range: null,
    }
    const actions = { setTimelineRange: vi.fn(), removeTimeline: vi.fn() }
    mounted = mountChromePart(TimelinePanels, { timelines: [timeline] }, { actions })
    const panel = () => mounted!.target.querySelector<HTMLElement>('.timeline-panel')!
    expect(panel().getAttribute('aria-label')).toBe(en('dlgTimelineAria', { name: 'Date' }))
    expect(panel().querySelector('.timeline-range')!.textContent).toBe('2025-11 – 2026-02')
    const months = () => [...panel().querySelectorAll<HTMLButtonElement>('.timeline-month')]
    expect(months().map((month) => month.textContent)).toEqual(['11', '12', '2026-01', '2'])
    expect(button(panel(), en('dlgTimelineClear')).disabled).toBe(true)

    click(months()[1]!)
    expect(actions.setTimelineRange).toHaveBeenLastCalledWith('timeline-1', {
      start: monthKey(2025, 12),
      end: monthKey(2025, 12),
    })
    // the controller applies it and publishes the range
    mounted.destroy()
    const ranged = { ...timeline, range: { start: monthKey(2025, 12), end: monthKey(2025, 12) } }
    mounted = mountChromePart(TimelinePanels, { timelines: [ranged] }, { actions })
    expect(panel().querySelector('.timeline-range')!.textContent).toBe('2025-12')
    expect(months().map((month) => month.classList.contains('selected'))).toEqual([
      false,
      true,
      false,
      false,
    ])
    months()[3]!.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    expect(actions.setTimelineRange).toHaveBeenLastCalledWith('timeline-1', {
      start: monthKey(2025, 12),
      end: monthKey(2026, 2),
    })
    click(button(panel(), en('dlgTimelineClear')))
    expect(actions.setTimelineRange).toHaveBeenLastCalledWith('timeline-1', null)
    click(button(panel(), en('dlgTimelineRemove')))
    expect(actions.removeTimeline).toHaveBeenCalledWith('timeline-1')
  })

  it('the field picker creates a slicer or a timeline and shows why a pick failed', async () => {
    const picker = {
      sheetId: 's1',
      pivotPath: 'xl/pivotTables/pivotTable1.xml',
      fields: [
        { field: 0, name: 'Region' },
        { field: 2, name: 'Product' },
      ],
    }
    const createPivotFilter = vi.fn((_kind: string, _picker: unknown, field: number) =>
      field === 2 ? 'The pivot table changed.' : null,
    )
    mounted = mountChromePart(Dialogs, {}, { actions: { createPivotFilter } })
    mounted.chrome.openDialog({ kind: 'pivot-field-picker', filter: 'timeline', picker })
    flushSync()
    let card = await dialogCard(mounted.target)
    expect(card.getAttribute('aria-label')).toBe(en('dlgTimelineInsertTitle'))
    expect(card.getAttribute('aria-modal')).toBe('true')
    click(button(card, 'Product'))
    expect(createPivotFilter).toHaveBeenLastCalledWith('timeline', picker, 2)
    expect(card.querySelector('[role="alert"]')!.textContent).toBe('The pivot table changed.')
    expect(mounted.chrome.dialog).not.toBeNull()

    mounted.chrome.openDialog({ kind: 'pivot-field-picker', filter: 'slicer', picker })
    flushSync()
    card = await dialogCard(mounted.target)
    expect(card.getAttribute('aria-label')).toBe(en('dlgSlicerInsertTitle'))
    click(button(card, 'Region'))
    expect(createPivotFilter).toHaveBeenLastCalledWith('slicer', picker, 0)
    expect(mounted.chrome.dialog).toBeNull()
  })
})

const barChart: ChartVisualState = {
  chartTypes: ['barChart'],
  title: 'Sales',
  legend: 'right',
  dataLabels: 'value',
  valueAxis: { min: 0 },
  gapWidthPct: 150,
  series: [
    {
      name: 'North',
      categories: ['Q1', 'Q2'],
      values: [1, 2],
      color: '#4472c4',
      valuesRef: 'Sheet1!$B$2:$B$3',
    },
    { name: 'South', categories: ['Q1', 'Q2'], values: [3, 4], valuesRef: 'Sheet1!$C$2:$C$3' },
  ],
}

describe('chart panels', () => {
  it('the chart Format pane edits the selected element and commits fields on blur', async () => {
    const editChart = vi.fn()
    const closeChartPanel = vi.fn()
    const panel: ChartPanelState = {
      kind: 'format',
      chart: barChart,
      element: { kind: 'series', seriesIndex: 1 },
      supported: true,
    }
    mounted = mountChromePart(
      ChartFormatPane,
      { panel },
      { actions: { editChart, closeChartPanel } },
    )
    const pane = mounted.target.querySelector<HTMLElement>('.chart-format-pane')!
    expect(pane.querySelector('header span')!.textContent).toBe(
      en('appFormatHeader', { target: en('appSeriesQuoted', { name: 'South' }) }),
    )

    // the series fill: a palette swatch, lower-cased
    click(pane.querySelector('.color-well')!)
    // the palette loads on first open
    await vi.waitFor(() => {
      flushSync()
      expect(pane.querySelector('.gcp-swatch')).not.toBeNull()
    })
    click(pane.querySelector('.gcp-swatch')!)
    expect(editChart).toHaveBeenLastCalledWith({ seriesColors: { '1': expect.any(String) } })
    const picked = editChart.mock.lastCall![0].seriesColors['1'] as string
    expect(picked).toBe(picked.toLowerCase())

    // text fields commit on blur, and only a change
    const title = pane.querySelector<HTMLInputElement>('input[type="text"][maxlength="255"]')!
    blur(title)
    expect(editChart).toHaveBeenCalledTimes(1)
    title.value = 'Revenue'
    blur(title)
    expect(editChart).toHaveBeenLastCalledWith({ title: 'Revenue' })

    // the axis bounds: a number, or empty for automatic
    const [min, max] = [...pane.querySelectorAll<HTMLInputElement>('input[type="number"]')]
    min!.value = ''
    blur(min!)
    expect(editChart).toHaveBeenLastCalledWith({ valueAxis: { min: null } })
    max!.value = '10'
    keydown(max!, { key: 'Enter' })
    blur(max!)
    expect(editChart).toHaveBeenLastCalledWith({ valueAxis: { max: 10 } })

    // the gap width lands once, on release
    const gap = pane.querySelector<HTMLInputElement>('input[type="range"]')!
    gap.value = '200'
    gap.dispatchEvent(new Event('pointerup', { bubbles: true }))
    expect(editChart).toHaveBeenLastCalledWith({ gapWidthPct: 200 })

    // the gridlines check applies at once
    const gridlines = pane.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(gridlines.checked).toBe(true)
    gridlines.click()
    flushSync()
    expect(editChart).toHaveBeenLastCalledWith({ gridlines: false })

    // a Dropdown picks the legend position
    const legend = pane.querySelector<HTMLButtonElement>(
      `.gs-dd-btn[aria-label^="${en('appLegendPosition')}: "]`,
    )!
    click(legend)
    click(
      [...pane.querySelectorAll<HTMLButtonElement>('.gs-dd-item')].find(
        (item) => item.textContent === en('appLegendBottom'),
      )!,
    )
    expect(editChart).toHaveBeenLastCalledWith({ legend: 'bottom' })

    click(button(pane, en('appClose')))
    expect(closeChartPanel).toHaveBeenCalled()
  })

  it('Select Data renames one combo series without unlinking the other headers', async () => {
    const chartPath = 'xl/charts/chart1.xml'
    const book = readFileSync(
      join(__dirname, '../../../fixtures/sheets/21-charts-combo-chartsheet.xlsx'),
    )
    const original = await (await JSZip.loadAsync(book)).file(chartPath)!.async('string')
    const chart = {
      ...barChart,
      chartTypes: ['barChart', 'lineChart'],
      series: comboSeriesSetDefaults(
        ['Online', 'Retail', 'Margin %'].map((name) => ({
          name,
          values: [1],
          categories: ['Jan'],
        })),
      ),
    }
    const panel: ChartPanelState = { kind: 'select-data', chart, element: null, supported: true }
    const editChart = vi.fn()
    mounted = mountChromePart(
      SelectDataDialog,
      { panel },
      { actions: { editChart, closeChartPanel() {} } },
    )
    type(mounted.target.querySelector('input')!, 'Web')
    click(button(mounted.target, en('appOk')))
    await vi.waitFor(() => expect(editChart).toHaveBeenCalled())
    const xml = applyChartEdit(original, { chartPath, ...editChart.mock.lastCall![0] })
    expect(xml).toContain('<c:v>Web</c:v>')
    expect(xml).toContain('Data!$C$1')
    expect(xml).toContain('Data!$E$1')
  })

  it('Select Data reorders, adds and removes series and applies them as one edit', async () => {
    const editChart = vi.fn()
    const closeChartPanel = vi.fn()
    const readChartVector = async (range: string) =>
      range.startsWith('Sheet1!')
        ? { vector: [3, 4], ref: range }
        : { vector: [5, '6', 'x'], ref: `Sheet1!${range}` }
    const chart = {
      ...barChart,
      chartTypes: ['barChart', 'lineChart'],
      series: comboSeriesSetDefaults(barChart.series),
    }
    const panel: ChartPanelState = {
      kind: 'select-data',
      chart,
      element: null,
      supported: seriesReplaceable(chart),
    }
    mounted = mountChromePart(
      SelectDataDialog,
      { panel },
      { actions: { editChart, closeChartPanel, readChartVector } },
    )
    const card = mounted.target.querySelector<HTMLElement>('[role="dialog"]')!
    expect(card.getAttribute('aria-label')).toBe(en('appSelectDataSource'))
    const rows = () => [...card.querySelectorAll('.select-data-rows .select-data-row')]
    const names = () => rows().map((row) => row.querySelector('input')!.value)
    expect(names()).toEqual(['North', 'South'])
    expect(rows()[0]!.querySelectorAll('input')[1]!.placeholder).toBe('Sheet1!$B$2:$B$3')

    click(button(rows()[1]!, en('appMoveUp')))
    expect(names()).toEqual(['South', 'North'])
    click(button(card, en('appAddSeries')))
    expect(rows()).toHaveLength(3)

    // a new series needs values
    const ok = button(card, en('appOk'))
    click(ok)
    await vi.waitFor(() =>
      expect(card.querySelector('.chart-editor-error')!.textContent).toBe(
        en('appSeriesNeedsValues', { name: en('appSeriesN', { n: 3 }) }),
      ),
    )
    const added = rows()[2]!.querySelectorAll('input')
    type(added[0]!, 'West')
    type(added[1]!, 'D2:D4')
    click(button(rows()[1]!, en('appRemoveSeries')))
    expect(names()).toEqual(['South', 'West'])
    click(ok)
    await vi.waitFor(() => expect(closeChartPanel).toHaveBeenCalled())
    expect(editChart).toHaveBeenCalledTimes(1)
    const line = { plot: 'lineChart', secondaryAxis: true }
    expect(editChart).toHaveBeenCalledWith({
      seriesSet: [
        {
          ...line,
          name: 'South',
          values: [3, 4],
          categories: ['Q1', 'Q2'],
          valuesRef: 'Sheet1!$C$2:$C$3',
        },
        { ...line, name: 'West', values: [5, 6, 0], valuesRef: 'Sheet1!D2:D4' },
      ],
    })
  })

  it('Select Data explains why a combo chart cannot be edited', () => {
    const chart = { ...barChart, chartTypes: ['barChart', 'areaChart'] }
    const panel: ChartPanelState = {
      kind: 'select-data',
      chart,
      element: null,
      supported: seriesReplaceable(chart),
    }
    mounted = mountChromePart(SelectDataDialog, { panel })
    const card = mounted.target.querySelector<HTMLElement>('[role="dialog"]')!
    expect(card.textContent).toContain(en('appComboNoSelectData'))
    expect(button(card, en('appOk')).disabled).toBe(true)
  })
})

describe('the panel host', () => {
  it('renders each panel from the snapshot and loads it on first use', async () => {
    mounted = mountChromePart(
      Panels,
      {},
      {
        snapshot: {
          slicers: [slicer],
          watchCells: [],
          chartPanel: { kind: 'format', chart: barChart, element: null, supported: true },
        },
        actions: { resolveWatch: () => null },
      },
    )
    await vi.waitFor(() => {
      expect(mounted!.target.querySelector('.slicer-stack')).not.toBeNull()
      expect(mounted!.target.querySelector('.watch-window')).not.toBeNull()
      expect(mounted!.target.querySelector('.chart-format-pane')).not.toBeNull()
    }, 15_000)
    mounted.chrome.publish({ ...mounted.chrome.snapshot, watchCells: null, slicers: [] })
    flushSync()
    expect(mounted.target.querySelector('.watch-window')).toBeNull()
    expect(mounted.target.querySelector('.slicer-stack')).toBeNull()
  })
})
