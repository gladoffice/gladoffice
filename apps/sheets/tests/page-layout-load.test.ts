// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Page Layout, Print and Export as PDF load page-layout-actions.ts on first use (quality.md,
// Budgets): the command acts on the selection it was chosen on, and a load that fails says why
// (quality.md, Nothing spins forever).
import { afterEach, expect, it, vi } from 'vitest'
import { toSavePageSetupStates } from '../src/renderer/edit-journal'
import { ribbonDispatch, type RibbonDispatchDeps } from '../src/renderer/app/ribbon-dispatch'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
afterEach(() => {
  fixtures.splice(0).forEach((f) => f.dispose())
  vi.doUnmock('../src/renderer/page-layout-actions')
})

function context(f: ReturnType<typeof ribbonOpsFixture>, dispatch = ribbonDispatch) {
  return dispatch({
    ...f.ribbon,
    setMessage: (message: string) => f.messages.push(message),
    pageLayoutContext: () => f.pageLayout,
  } as unknown as RibbonDispatchDeps).ribbonContext()
}

it('Set Print Area while its code loads takes the selection it was chosen on', async () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  f.select('B2:D5')
  const ribbon = context(f)
  ribbon.handlePageLayoutCommand('print-area:set')
  // a click elsewhere, on another sheet, before the code arrives
  f.select('A1', 'total')
  await vi.waitFor(() => expect(f.applied).toHaveLength(1))
  await settle()
  expect(toSavePageSetupStates(f.state.editJournal)).toEqual([
    { sheetId: 'data', printArea: 'B2:D5' },
  ])
})

it('Export as PDF while its code loads lays out the sheet it was chosen on', async () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  let html = ''
  const exportPdf = vi.fn(async (payload: { html: string }) => {
    html = payload.html
    return { canceled: true }
  })
  vi.stubGlobal('desktopApi', { exportPdf })
  try {
    const ribbon = context(f)
    const layout = async (chosen: string, then: string) => {
      f.select('A1', chosen)
      const exporting = ribbon.handleExportPdf()
      f.select('A1', then)
      await exporting
      return html
    }
    const total = await layout('total', 'total')
    const data = await layout('data', 'data')
    expect(data).not.toBe(total)
    // another sheet picked while the code loads changes nothing
    expect(await layout('data', 'total')).toBe(data)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a Page Layout command, Print or Export as PDF whose code fails to load says why', async () => {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  vi.resetModules()
  vi.doMock('../src/renderer/page-layout-actions', () => {
    throw new TypeError('Failed to fetch dynamically imported module')
  })
  const { ribbonDispatch: fresh } = await import('../src/renderer/app/ribbon-dispatch')
  const ribbon = context(f, fresh)
  for (const run of [
    () => ribbon.handlePageLayoutCommand('print-area:set'),
    () => ribbon.handlePrint(),
    () => ribbon.handleExportPdf(),
  ]) {
    const before = f.messages.length
    await run()
    expect(f.messages.length).toBe(before + 1)
    // the load's error (vitest wraps the thrown one), not silence
    expect(f.messages.at(-1)).toBeTruthy()
  }
})
