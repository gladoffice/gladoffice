// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The status bar's zoom buttons and the Zoom dialog: the controls (found by their
// data-command) run the zoom commands, and the commands ask Univer for the sheet's zoom
// (docs/spec/editors.md, Docs and Sheets status bar).
import { afterEach, describe, expect, it } from 'vitest'
import { CommandType, ICommandService } from '@univerjs/core'
import { flushSync } from 'svelte'
import Chrome from '../src/chrome/Chrome.svelte'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { click, dialogCard, mountChromePart, type Mounted } from './chrome-harness'
import { parityWorkbook } from './parity-workbook'

let mounted: Mounted | null = null
const workbooks: ReturnType<typeof parityWorkbook>[] = []
afterEach(() => {
  mounted?.destroy()
  mounted = null
  document.body.innerHTML = ''
  workbooks.splice(0).forEach((workbook) => workbook.dispose())
})

/**
 * A workbook whose zoom command (sheets-ui's, which needs the rendered grid) records
 * the ratio it is asked for; the grid's zoom itself is the nightly E2E's.
 */
function zoomWorkbook() {
  const w = parityWorkbook()
  workbooks.push(w)
  const ratios: number[] = []
  w.univer
    .__getInjector()
    .get(ICommandService)
    .registerCommand({
      id: 'sheet.command.set-zoom-ratio',
      type: CommandType.COMMAND,
      handler: (_accessor, params?: { zoomRatio?: number }) => {
        ratios.push(Math.round((params?.zoomRatio ?? NaN) * 100) / 100)
        return true
      },
    })
  return { w, ratios }
}

const control = (command: string) => {
  const found = document.querySelector<HTMLElement>(`[data-command="${command}"]`)
  if (!found) throw new Error(`no control with data-command="${command}"`)
  return found
}

describe('status bar zoom buttons', () => {
  it('zoom in and zoom out run their commands', () => {
    mounted = mountChromePart(Chrome, {}, { snapshot: { zoomPercent: 100 } })
    click(control('zoom.in'))
    click(control('zoom.out'))
    expect(mounted.commands).toEqual(['zoom-in', 'zoom-out'])
  })

  it('zoom-in and zoom-out ask Univer for the next Excel zoom step, zoom-reset for 100 %', () => {
    const { w, ratios } = zoomWorkbook()
    handleRibbonCommand(w.ribbon, 'zoom-in')
    handleRibbonCommand(w.ribbon, 'zoom-reset')
    handleRibbonCommand(w.ribbon, 'zoom-out')
    expect(ratios).toEqual([1.1, 1, 0.9])
  })
})

describe('Zoom dialog', () => {
  const open = async () => {
    mounted = mountChromePart(Chrome, {}, { snapshot: { zoomPercent: 100 } })
    mounted.chrome.openDialog({ kind: 'zoom' })
    flushSync()
    await dialogCard()
    return mounted
  }
  const choose = (command: string) => {
    control(command).click()
    flushSync()
  }

  it('OK with a preset runs zoom:<percent> and closes', async () => {
    const m = await open()
    choose('dialog.zoom.200')
    click(control('dialog.zoom.ok'))
    expect(m.commands).toEqual(['zoom:200'])
    expect(m.chrome.dialog).toBeNull()
  })

  it('OK with a custom percent runs it; one out of range shows the error and runs nothing', async () => {
    const m = await open()
    choose('dialog.zoom.custom')
    const percent = control('dialog.zoom.percent') as HTMLInputElement
    percent.value = '5'
    percent.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(control('dialog.zoom.ok'))
    expect(m.commands).toEqual([])
    expect(document.querySelector('[role="alert"]')).not.toBeNull()
    percent.value = '37'
    percent.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    click(control('dialog.zoom.ok'))
    expect(m.commands).toEqual(['zoom:37'])
  })

  it('zoom:<percent> asks Univer for that zoom, clamped to 10-400 %', () => {
    const { w, ratios } = zoomWorkbook()
    handleRibbonCommand(w.ribbon, 'zoom:37')
    handleRibbonCommand(w.ribbon, 'zoom:900')
    expect(ratios).toEqual([0.37, 4])
  })

  it('Cancel closes without running anything', async () => {
    const m = await open()
    choose('dialog.zoom.50')
    click(control('dialog.zoom.cancel'))
    expect(m.commands).toEqual([])
    expect(m.chrome.dialog).toBeNull()
  })
})
