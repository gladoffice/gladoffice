// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The workbook visuals' code loads only for a workbook that has visuals
// (docs/spec/editors.md, Sheets chrome, First open).
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { queueSparklineInstall, queueVisualInstall } from '../src/renderer/univer-sync'
import { createEditJournal } from '../src/renderer/edit-journal'
import { installedVisualFrames } from '../src/renderer/visual-state'
import { setModuleLang } from '../src/renderer/i18n/locale'
import type { WorkbookVisualObject } from '../src/shared/desktop-api'
import type { LazyWorkbookState, UniverRuntime } from '../src/renderer/univer-state'

const loads = vi.hoisted(() => ({ count: 0 }))
vi.mock('../src/renderer/WorkbookVisuals', async (original) => {
  loads.count++
  return await original()
})

const chart: WorkbookVisualObject = {
  id: 'chart-1',
  sheetId: 'sheet-1',
  kind: 'chart',
  anchor: {
    fromRow: 0,
    fromColumn: 0,
    fromRowOffset: 0,
    fromColumnOffset: 0,
    toRow: 10,
    toColumn: 6,
    toRowOffset: 0,
    toColumnOffset: 0,
  },
  chart: {
    chartTypes: ['barChart'],
    barDirection: 'col',
    series: [{ name: 'Sales', categories: ['A', 'B'], values: [1, 2] }],
  },
} as unknown as WorkbookVisualObject

function harness(visuals: WorkbookVisualObject[]) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const worksheet = {
    getSheetId: () => 'sheet-1',
    getMaxRows: () => 100,
    getMaxColumns: () => 100,
    getColumnWidth: () => 80,
    getRowHeight: () => 20,
    getRange: () => ({}),
    getSheet: () => ({ getConfig: () => ({}) }),
    getSkeleton: () => undefined,
    addFloatDomToRange: () => ({ dispose() {} }),
  }
  const runtime = {
    univerAPI: {
      getActiveWorkbook: () => ({
        getId: () => 'wb',
        getSheetBySheetId: () => worksheet,
        getActiveSheet: () => worksheet,
        getSheets: () => [],
      }),
      registerComponent: (_key: string, view: ComponentType) => {
        act(() => root.render(createElement(view)))
        return { dispose() {} }
      },
    },
    univer: {
      __getInjector: () => ({
        get: () => ({
          getRenderById: () => ({
            mainComponent: {},
            engine: { getCanvasElement: () => host },
            with: () => ({ getCurrentParam: () => ({ sheetId: 'sheet-1' }) }),
          }),
        }),
      }),
    },
  } as unknown as UniverRuntime
  const state = {
    file: { sessionId: 'test', visuals, sheets: [{ id: 'sheet-1', cellImages: [] }] },
    editJournal: createEditJournal(),
  } as unknown as LazyWorkbookState
  const disposables = { current: [] as { dispose(): void }[] }
  const timer = { current: null as ReturnType<typeof setTimeout> | null }
  const sparklines = { current: [] as { dispose(): void }[] }
  const sparklineTimer = { current: null as ReturnType<typeof setTimeout> | null }
  const install = () => {
    queueVisualInstall(runtime, { current: state }, disposables, timer)
    queueSparklineInstall(runtime, { current: state }, sparklines, sparklineTimer)
  }
  const done = async () => {
    for (const disposable of [...disposables.current, ...sparklines.current]) disposable.dispose()
    await act(async () => root.unmount())
    host.remove()
  }
  return { host, install, done, idle: () => !timer.current && !sparklineTimer.current }
}

afterEach(() => vi.unstubAllGlobals())

it('a workbook without visuals does not load the visuals code', async () => {
  const sheet = harness([])
  sheet.install()
  await vi.waitFor(() => expect(sheet.idle()).toBe(true))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(loads.count).toBe(0)
  expect(installedVisualFrames('sheet-1')).toEqual([])
  await sheet.done()
})

it('a workbook with a chart loads the visuals code and shows the chart', async () => {
  setModuleLang('en')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const sheet = harness([chart])
  sheet.install()
  await vi.waitFor(() => expect(sheet.host.querySelector('.xlsx-chart')).not.toBeNull(), {
    timeout: 10_000,
  })
  expect(loads.count).toBe(1)
  expect(installedVisualFrames('sheet-1').map((frame) => frame.visual.id)).toEqual(['chart-1'])
  await sheet.done()
})
