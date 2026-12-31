// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Ribbon commands that open a dialog, at the command layer: the chrome runs its own
// dialogs (runChromeCommand), and hands the rest to the real dispatcher
// (handleRibbonCommand) on a real workbook. Each test checks which dialog opened, not
// only that one did.
import { CommandType, ICommandService } from '@univerjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChromeCommand } from '../src/chrome/commands'
import { EMPTY_SNAPSHOT, type ChromeDialog } from '../src/chrome/types'
import { provideFind } from '../src/renderer/find-loader'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import Chrome from '../src/chrome/Chrome.svelte'
import { click, mountChromePart } from './chrome-harness'
import { parityWorkbook } from './parity-workbook'

// Univer's find plugins need its UI, which a headless workbook does not load: Find installs
// as a stub, and the test checks the operation the Find command asks for once it has loaded.
vi.mock('../src/renderer/find-feature', () => ({
  installFind: async () => ({ service: {}, close: () => {}, dispose: () => {} }),
}))

const books: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
})

/** Runs a command as the chrome does: its own dialogs first, else the dispatcher. */
function ribbonOverWorkbook() {
  const book = parityWorkbook({ 0: { 0: { v: 'kept' } } })
  books.push(book)
  const executed: string[] = []
  provideFind(book.runtime, {
    lazyWorkbookRef: { current: null },
    setMessage: () => {},
    setFindReplaceService: () => {},
  })
  book.univer
    .__getInjector()
    .get(ICommandService)
    .registerCommand({
      id: 'ui.operation.open-find-dialog',
      type: CommandType.OPERATION,
      handler: () => {
        executed.push('open-find-dialog')
        return true
      },
    })
  const dialogs: ChromeDialog[] = []
  const dispatched: string[] = []
  book.ribbon.openDialog = (dialog) => void dialogs.push(dialog)
  const host = {
    snapshot: { ...EMPTY_SNAPSHOT, openingWorkbook: false },
    actions: {
      pivotEditSeed: () => null,
      refreshPivot: () => null,
      command: (command: string) => handleRibbonCommand(book.ribbon, command),
      runAiPreset: () => {},
    },
    t: ((key: string) => key) as never,
    openDialog: (dialog: ChromeDialog) => void dialogs.push(dialog),
  }
  const run = (command: string) => {
    if (runChromeCommand(command, host)) return
    dispatched.push(command)
    handleRibbonCommand(book.ribbon, command)
  }
  return { book, dialogs, dispatched, executed, run }
}

describe('Insert tab dialogs', () => {
  it('Insert › Symbol (insert-symbol) opens the symbol dialog', () => {
    const r = ribbonOverWorkbook()
    r.run('insert-symbol')
    expect(r.dispatched).toEqual(['insert-symbol'])
    expect(r.dialogs).toEqual([{ kind: 'symbol' }])
  })

  it('Insert › Icons (insert-icons) opens the icons dialog', () => {
    const r = ribbonOverWorkbook()
    r.run('insert-icons')
    expect(r.dialogs).toEqual([{ kind: 'icons' }])
  })

  it('Insert › Equation (insert-equation) opens the equation dialog', () => {
    const r = ribbonOverWorkbook()
    r.run('insert-equation')
    expect(r.dialogs).toEqual([{ kind: 'equation' }])
  })

  it('Insert › Chart video (insert-chart-video) runs with no chart selected', () => {
    const r = ribbonOverWorkbook()
    const open = vi.fn()
    r.book.ribbon.openChartVideo = open
    r.run('insert-chart-video')
    expect(open).toHaveBeenCalledOnce()
  })
})

describe('Home and Data tab dialogs', () => {
  it('Home › Format › Column Width (col-width-open) opens the column width dialog', () => {
    const r = ribbonOverWorkbook()
    r.run('col-width-open')
    expect(r.dialogs).toEqual([{ kind: 'axis-size', axis: 'col' }])
    // the chrome handles it; the dispatcher is not asked
    expect(r.dispatched).toEqual([])
  })

  it('Data › Consolidate (consolidate-open) opens the Consolidate dialog', () => {
    const r = ribbonOverWorkbook()
    r.run('consolidate-open')
    expect(r.dialogs).toEqual([{ kind: 'consolidate' }])
    expect(r.dispatched).toEqual([])
  })

  it('Home › Find (find) asks the grid for its Find dialog', async () => {
    const r = ribbonOverWorkbook()
    r.run('find')
    expect(r.dispatched).toEqual(['find'])
    await vi.waitFor(() => expect(r.executed).toEqual(['open-find-dialog']))
    expect(r.dialogs).toEqual([])
  })
})

describe('ribbon buttons carry their coverage id', () => {
  it('the Clipboard buttons are found by data-command and run their command', () => {
    const mounted = mountChromePart(Chrome, {})
    try {
      for (const command of ['paste', 'cut', 'copy', 'format-painter']) {
        const button = document.querySelector<HTMLElement>(`[data-command="ribbon.${command}"]`)
        expect(button).not.toBeNull()
        click(button!)
      }
      expect(mounted.commands).toEqual(['paste', 'cut', 'copy', 'format-painter'])
    } finally {
      mounted.destroy()
    }
  })
})
