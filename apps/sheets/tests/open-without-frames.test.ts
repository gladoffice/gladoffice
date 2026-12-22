// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/sheets-agent.md: a workbook opened where the browser draws no frames
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/univer-sync', async (original) => ({
  ...(await original<typeof import('../src/renderer/univer-sync')>()),
  loadWorkbookSkeleton: vi.fn(),
  applyWorkbookNotes: vi.fn(),
  applyDefinedNames: vi.fn(),
}))
vi.mock('../src/renderer/calc-options', () => ({ resetCalculationMode: vi.fn() }))
const { lazyWorkbookOpener } = await import('../src/renderer/app/open-lazy-workbook')

afterEach(() => vi.unstubAllGlobals())

it('a workbook opened where no frames are drawn still reports its first range', async () => {
  vi.stubGlobal('requestAnimationFrame', () => 0)
  const none = { current: null }
  const list = { current: [] }
  const deps = {
    commitActiveEditor: async () => true,
    setWorkbookFile: vi.fn(),
    univerRef: { current: { univerAPI: { getActiveWorkbook: () => null } } },
    lazyWorkbookRef: { current: null },
    demoVisualInstallTimerRef: none,
    demoVisualDisposablesRef: list,
    pageBreakLayersRef: { current: new Map() },
    setPageBreakPreviewSheets: vi.fn(),
    setRevision: vi.fn(),
    lazyPreviewRef: { current: null },
    setPendingEdits: vi.fn(),
    setSlicers: vi.fn(),
    setTimelines: vi.fn(),
    chrome: { dialog: null },
    visualDisposablesRef: list,
  } as unknown as Parameters<typeof lazyWorkbookOpener>[0]
  const onInitialRangeLoaded = vi.fn()
  const file = { sheets: [], visuals: [], fileBytes: 0, sessionId: 's' } as unknown as Parameters<
    ReturnType<typeof lazyWorkbookOpener>['openLazyWorkbook']
  >[0]
  expect(await lazyWorkbookOpener(deps).openLazyWorkbook(file, { onInitialRangeLoaded })).toBe(true)
  expect(onInitialRangeLoaded).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(onInitialRangeLoaded).toHaveBeenCalledOnce())
})
