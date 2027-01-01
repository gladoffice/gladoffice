// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { IUndoRedoService, LocaleService } from '@univerjs/core'
import { strFromU8, strToU8, zipSync } from 'fflate'
import { flushSync } from 'svelte'
import { afterAll, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { NEVER } from 'rxjs'
import { IMarkSelectionService } from '@univerjs/sheets-ui'
import { ComponentManager, ISidebarService, RediContext } from '@univerjs/ui'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import { useRegionFormats } from '@gladoffice/sheets-core/region-formats'
import Dialogs from '../src/chrome/dialogs/Dialogs.svelte'
import { selectedChartEcho } from '../src/renderer/app/chrome-echo'
import { namesProtection } from '../src/renderer/app/names-protection'
import { selectionHelpers } from '../src/renderer/app/selection-helpers'
import { installPanelNumbers } from '../src/renderer/panel-numbers'
import { createChromeActions } from '../src/renderer/app/chrome-actions'
import { handleRibbonCommand, type RibbonCommandContext } from '../src/renderer/ribbon-actions'
import { toSelectionFormat } from '../src/renderer/selection-format'
import { applyChangePlan, planFromOps } from '../src/renderer/op-executor'
import { applyWorkbookTheme } from '../src/renderer/workbook-theme'
import { THEME_PRESETS } from '../src/renderer/themes'
import { applyChartEdit } from '../src/renderer/visual-edit-sync'
import { click, dialogCard, mountChromePart } from './chrome-harness'
import { cleanSaveProblems, parts } from './helpers/browser-save'
import { controllers, gridRules, select } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

vi.hoisted(() => (globalThis.Path2D ??= class {} as never))
// The range picker needs the canvas. The rule editor keeps the ranges it opened with.
vi.mock('@univerjs/sheets-formula-ui', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  RangeSelector: () => null,
}))
afterAll(closeWorkbooks)

/** the workbook has no grid UI, to which a closed dialog gives the focus */
const NO_GRID = { focusGrid() {} }

async function submitRule(live: Awaited<ReturnType<typeof liveWorkbook>>, sheet: string) {
  const injector = live.runtime.univer.__getInjector()
  injector.add([ComponentManager])
  injector.add([ISidebarService, { useValue: { sidebarOptions$: NEVER } as never }])
  injector.createInstance(controllers.get('ConditionalFormattingPanelController')!)
  useRegionFormats('DE')
  installPanelNumbers(injector, () => false)
  const Panel = injector.get(ComponentManager).get('sheet.conditional.formatting.panel')
  const rule = gridRules(live, sheet).find((r) => r.ranges[0]!.startColumn === 7)!
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await act(async () =>
    root.render(
      createElement(RediContext.Provider, { value: { injector } }, createElement(Panel, { rule })),
    ),
  )
  expect(host.querySelector('input')!.value).toBe('1.11.2026')
  await act(async () => {
    host.querySelectorAll('button')[1]!.click()
    root.unmount()
  })
  host.remove()
  useRegionFormats(undefined)
  vi.unstubAllGlobals()
}

function file(name: string) {
  const bytes = new Uint8Array(
    readFileSync(join(__dirname, '../../../fixtures/sheets', name + '.xlsx')),
  )
  const files = parts(bytes)
  const change = (part: string, from: RegExp, to: string) => {
    files[part] = strToU8(strFromU8(files[part]!).replace(from, to))
  }
  if (name.startsWith('29')) {
    // Edit PivotTable accepts a pivot without a report filter.
    const part = 'xl/pivotTables/pivotTable1.xml'
    change(part, /<pageFields.*?<\/pageFields>/, '')
    change(part, / axis="axisPage"/, '')
  } else if (name.startsWith('11'))
    change('xl/workbook.xml', /name="OrderEUR"/, 'name="OrderEUR" comment="Before tax"')
  else if (name.startsWith('19'))
    change(
      'xl/charts/chart1.xml',
      /<c:rich>.*?<\/c:rich>/,
      '<c:strRef><c:f>\'Sales channels\'!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Online</c:v></c:pt></c:strCache></c:strRef>',
    )
  else if (name.startsWith('02')) {
    change(
      'xl/styles.xml',
      /<sz val="12"\/><color theme="1"\/>/,
      '<sz val="12.5"/><color theme="4" tint="0.4"/>',
    )
    change(
      'xl/styles.xml',
      /<xf numFmtId="0" fontId="2" [^>]+\/>/,
      '<xf numFmtId="164" fontId="2" fillId="2" borderId="1" xfId="0" applyAlignment="1" applyProtection="1"><alignment textRotation="27"/><protection locked="0"/></xf>',
    )
  } else return bytes
  return zipSync(files)
}
it.each([
  ['format-cells', '02-fonts-fills-borders', 'Fonts', 'B4:B8'],
  ['conditional-format', '13-cf-cell-rules', 'Grades', 'H2'],
  ['header-footer-open', '24-print-setup', 'Price list', 'A1'],
  ['name-manager-open', '11-cross-sheet-named-ranges', 'Orders', 'E2'],
  ['allow-edit-ranges-open', '25-protection', 'Loan calculator', 'D3'],
  ['link-open', '23-comments-hyperlinks', 'Links', 'B5'],
  ['pivot-edit', '29-pivot-table', 'Pivot', 'A3'],
  ['chart-element-title', '19-charts-column-bar', 'Sales channels', 'A1'],
])('accepting untouched %s keeps the workbook and Undo', async (command, name, sheet, cell) => {
  const bytes = file(name)
  const live = await liveWorkbook(bytes)
  select(live, sheet, cell)
  const { runtime } = live
  const state = live.state()
  const history = runtime.univer.__getInjector().get(IUndoRedoService)
  const before = history.pitchTopUndoElement()
  if (command === 'conditional-format') await submitRule(live, sheet)
  else {
    const ctx = {
      univerRef: { current: runtime },
      lazyWorkbookRef: { current: state },
      setMessage: vi.fn(),
      setPendingEdits: vi.fn(),
      refreshLazyVisuals() {},
    }
    const selection = selectionHelpers(ctx as never)
    const range = live.sheet(sheet).getRange(cell)
    const selectionFormat = toSelectionFormat(
      selection.selectionStyle(range),
      range.getNumberFormat(),
      selection.selectionLinkTarget(range),
    )
    const selectedVisual = state.file.visuals.find((v) => v.kind === 'chart') ?? null
    const selectedChart = selectedChartEcho({ ...ctx, selectedVisual } as never)
    const workbook = runtime.univerAPI.getActiveWorkbook()!
    const pivot = {
      ...ctx,
      pivotEditContextRef: { current: null },
      slicers: [],
      timelines: [],
      setSlicers() {},
      setTimelines() {},
    }
    const ribbon: Partial<RibbonCommandContext> = {
      ...ctx,
      selectedVisual,
      selectedChart,
      chartEditRef: { current: (key, edit) => applyChartEdit(ctx as never, key, edit) },
      refreshSelectionFormatRef: { current() {} },
      runOps: (ops) =>
        applyChangePlan(
          planFromOps(ops, workbook, 'ribbon'),
          { ...ctx, workbook, runtime, state } as never,
          { userFacing: true },
        ),
    }
    const dispatch = vi.fn((cmd: string) =>
      handleRibbonCommand(ribbon as RibbonCommandContext, cmd),
    )
    const actions = createChromeActions({
      ...ctx,
      ...selection,
      ...namesProtection(ctx),
      pageLayoutContext: () => ctx,
      dataToolsContext: () => ctx,
      pivotContext: () => pivot,
      handleRibbonCommand: dispatch,
    } as never)
    const ui = mountChromePart(
      Dialogs,
      {},
      { snapshot: { selectionFormat, selectedChart }, actions: { ...actions, ...NO_GRID } },
    )
    try {
      for (let tab = 0; tab < (command === 'format-cells' ? 6 : 1); tab++) {
        ui.chrome.run(command)
        flushSync()
        expect(ui.chrome.dialog).not.toBeNull()
        const card = await dialogCard()
        if (command === 'format-cells') click(card.querySelectorAll('[role=tab]')[tab]!)
        if (command === 'link-open' || command === 'chart-element-title')
          expect(card.querySelector('input')!.value).toBe(
            command === 'link-open' ? "#'Review'!C4" : 'Online',
          )
        if (command === 'name-manager-open') click(card.querySelector('[title="OrderEUR"]')!)
        if (command === 'header-footer-open')
          expect
            .soft([...card.querySelectorAll('input')].map((i) => i.value))
            .toContain('Price list')
        const ok = card.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!
        expect(ok.disabled).toBe(command === 'name-manager-open')
        ok.click()
        flushSync()
        if (!ok.disabled) expect(ui.chrome.dialog).toBeNull()
        expect(dispatch).not.toHaveBeenCalled()
        expect(ctx.setMessage).not.toHaveBeenCalled()
      }
    } finally {
      ui.destroy()
    }
  }
  expect(history.pitchTopUndoElement()).toBe(before)
  const saved = await live.save()
  expect(cleanSaveProblems(bytes, saved)).toEqual([])
  expect(sameBytes(bytes, saved)).toBe(true)
})

it.each([
  [
    'footer',
    4,
    '<oddHeader>&amp;L&amp;G&amp;C&amp;"Calibri,Bold"&amp;14Price list&amp;R&amp;D &amp;T</oddHeader>',
    '&amp;CMine&amp;R&amp;F',
  ],
  [
    'header',
    2,
    '<oddFooter>&amp;L&amp;A&amp;CPage &amp;P of &amp;N&amp;R&amp;F</oddFooter>',
    '&amp;L&amp;G&amp;C&amp;&quot;Calibri,Bold&quot;&amp;14Price list&amp;RMine',
  ],
])(
  'an edited %s keeps the other half, and the words and picture of its own sections',
  async (_half, box, kept, edited) => {
    const live = await liveWorkbook(file('24-print-setup'))
    select(live, 'Price list', 'A1')
    const ctx = {
      univerRef: { current: live.runtime },
      lazyWorkbookRef: { current: live.state() },
      setMessage: vi.fn(),
      setPendingEdits: vi.fn(),
    }
    const actions = createChromeActions({ ...ctx, pageLayoutContext: () => ctx } as never)
    const ui = mountChromePart(Dialogs, {}, { actions: { ...actions, ...NO_GRID } })
    ui.chrome.run('header-footer-open')
    flushSync()
    const card = await dialogCard()
    const input = card.querySelectorAll('input')[box]!
    input.value = 'Mine'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(card.querySelector('.gladoffice-dialog-primary')!)
    ui.destroy()
    const sheet = strFromU8(parts(await live.save())['xl/worksheets/sheet1.xml']!)
    expect(sheet).toContain(kept)
    expect(sheet).toContain(edited)
  },
)

it('Header & Footer changes nothing on a sheet that is still being read', async () => {
  const live = await liveWorkbook(file('24-print-setup'))
  select(live, 'Price list', 'A1')
  const state = live.state()
  state.sheetProtections.delete(live.sheet('Price list').getSheetId())
  const ctx = {
    univerRef: { current: live.runtime },
    lazyWorkbookRef: { current: state },
    setMessage: vi.fn(),
    setPendingEdits: vi.fn(),
  }
  const actions = createChromeActions({ ...ctx, pageLayoutContext: () => ctx } as never)
  const ui = mountChromePart(Dialogs, {}, { actions: { ...actions, ...NO_GRID } })
  ui.chrome.run('header-footer-open')
  flushSync()
  const card = await dialogCard()
  expect(card.querySelector('[role=alert]')!.textContent).toContain('still indexing')
  const input = card.querySelector('input')!
  input.value = 'Mine'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  click(card.querySelector('.gladoffice-dialog-primary')!)
  expect(ctx.setPendingEdits).not.toHaveBeenCalled()
  ui.destroy()
})

it('the list of conditional formats names a limit of zero', async () => {
  const live = await liveWorkbook(file('13-cf-cell-rules'))
  select(live, 'Grades', 'H2')
  const rule = gridRules(live, 'Grades').find((r) => r.ranges[0]!.startColumn === 7)!
  Object.assign(rule.rule, { operator: 'greaterThan', value: 0 })
  const injector = live.runtime.univer.__getInjector()
  injector.add([ComponentManager])
  injector.add([ISidebarService, { useValue: { sidebarOptions$: NEVER } as never }])
  injector.add([IMarkSelectionService, { useValue: {} as never }])
  injector.add([controllers.get('ConditionalFormattingI18nController')!])
  injector.createInstance(controllers.get('ConditionalFormattingPanelController')!)
  const locale = injector.get(LocaleService)
  locale.load({
    [locale.getCurrentLocale()]: {
      'sheets-conditional-formatting-ui': {
        panel: { managerRuleSelect: '{0}' },
        preview: { describe: { greaterThan: 'above {0}!' } },
      },
    },
  } as never)
  const Panel = injector.get(ComponentManager).get('sheet.conditional.formatting.panel')
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await act(async () =>
    root.render(createElement(RediContext.Provider, { value: { injector } }, createElement(Panel))),
  )
  expect(host.textContent).toContain('above 0!')
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('the theme colours and fonts reopen as selected', async () => {
  const live = await liveWorkbook(file('02-fonts-fills-borders'))
  const state = live.state()
  const ember = THEME_PRESETS.find((t) => t.id === 'ember')!
  applyWorkbookTheme(live.runtime, { current: state }, state, ember)
  const bytes = await live.save()
  const book = await liveWorkbook(bytes)
  expect(book.state().file).toMatchObject({
    themeColors: ember.colors.values,
    themeFonts: { major: ember.fonts.major, minor: ember.fonts.minor },
  })
  expect(sameBytes(bytes, await book.save())).toBe(true)
})
