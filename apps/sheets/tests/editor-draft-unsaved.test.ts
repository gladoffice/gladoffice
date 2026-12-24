// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/sheets-priority-parity.md: the shell protects actual text changes in an open cell or
// formula editor immediately; merely opening an editor remains clean. The App's journal
// listener (app/sheet-listeners.ts) sees the editor's text mutation as Univer reports it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CommandType,
  DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY,
  DOCS_NORMAL_EDITOR_UNIT_ID_KEY,
  ICommandService,
} from '@univerjs/core'
import { FUniver } from '@univerjs/core/lib/facade'
import { UniverRenderEnginePlugin } from '@univerjs/engine-render'
import { installJournalListener } from '../src/renderer/app/sheet-listeners'
import { workbookFixture } from './shared-agent-fixture'

const RICH_TEXT_EDITING = 'doc.mutation.rich-text-editing'
const cleanups: (() => void)[] = []
afterEach(() => cleanups.splice(0).forEach((dispose) => dispose()))

function openWorkbook() {
  const f = workbookFixture(
    true,
    false,
    undefined,
    (univer) => univer.registerPlugin(UniverRenderEnginePlugin),
    undefined,
    {},
    'editor-draft',
  )
  const api = FUniver.newAPI(f.runtime.univer)
  Object.assign(f.runtime.univerAPI, { addEvent: api.addEvent.bind(api), Event: api.Event })
  // the docs editor plugins are not loaded here; the mutation stands for the one they register
  const commands = f.runtime.univer.__getInjector().get(ICommandService)
  commands.registerCommand({
    id: RICH_TEXT_EDITING,
    type: CommandType.MUTATION,
    handler: () => true,
  })
  const editingCellRef = { current: false }
  const setNeedsSave = vi.fn()
  const notifyPendingEdits = vi.fn()
  ;(window as { desktopApi?: unknown }).desktopApi = { notifyPendingEdits }
  const listener = installJournalListener({
    runtime: f.runtime,
    editingCellRef,
    setNeedsSave,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    queueChartDataSync: () => {},
    setMessage: () => {},
    setPendingEdits: () => {},
    pageBreakLayersRef: { current: new Map() },
    installPageBreakLayers: () => {},
    refreshLazyVisuals: () => {},
    sparklineDisposablesRef: { current: [] },
    sparklineTimerRef: { current: null },
  })
  cleanups.push(() => {
    listener.dispose()
    f.dispose()
    delete (window as { desktopApi?: unknown }).desktopApi
  })
  const type = (unitId: string, isSync = false) =>
    commands.executeCommand(RICH_TEXT_EDITING, { unitId, isSync, actions: [] })
  return { editingCellRef, setNeedsSave, notifyPendingEdits, type }
}

describe('an uncommitted editor draft marks the workbook unsaved', () => {
  it.each([
    ['cell editor', DOCS_NORMAL_EDITOR_UNIT_ID_KEY],
    ['formula bar', DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY],
  ])('typing in the %s marks the tab unsaved and protects reload', async (_, unitId) => {
    const d = openWorkbook()
    d.editingCellRef.current = true
    await d.type(unitId)
    expect(d.setNeedsSave).toHaveBeenCalledWith(true)
    expect(d.notifyPendingEdits).toHaveBeenCalledWith('a cell the user is typing in')
  })

  it('merely opening an editor remains clean', async () => {
    const d = openWorkbook()
    // a mutation Univer replays to keep the cell editor and the formula bar in step is not typing
    d.editingCellRef.current = true
    await d.type(DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY, true)
    // a text change while no cell edit is open (another doc) is not a draft
    d.editingCellRef.current = false
    await d.type(DOCS_FORMULA_BAR_EDITOR_UNIT_ID_KEY)
    expect(d.setNeedsSave).not.toHaveBeenCalled()
    expect(d.notifyPendingEdits).not.toHaveBeenCalled()
  })
})
