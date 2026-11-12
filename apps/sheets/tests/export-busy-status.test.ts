// SPDX-License-Identifier: Apache-2.0
// File › Export CSV, TSV and HTML show their status before the work starts
// (docs/spec/editors.md, Sheets output; docs/spec/shell.md, Long actions).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleExportCsv, withSaveStatus } from '../src/renderer/csv-export'
import { handleExportHtml } from '../src/renderer/table-export'

/** Frames run only when the test says so, so the order around nextPaint is visible. */
function holdFrames(): () => Promise<void> {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback)
    return frames.length
  })
  return async () => {
    for (const frame of frames.splice(0)) frame(0)
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/** A workbook whose first read logs 'work', with the status at that moment. */
function exportContext(events: string[]) {
  let message = ''
  const ctx = {
    univerRef: {
      current: {
        univerAPI: {
          getActiveWorkbook: () => {
            events.push(`work (status: ${message})`)
            return null
          },
        },
      },
    },
    lazyWorkbookRef: { current: null },
    setMessage: (next: string) => {
      message = next
      events.push(`status: ${next}`)
    },
  }
  return ctx
}

afterEach(() => vi.unstubAllGlobals())

describe('Sheets export status', () => {
  for (const [label, run, busy] of [
    ['CSV', (ctx: never) => handleExportCsv(ctx), 'Exporting CSV…'],
    ['TSV', (ctx: never) => handleExportCsv(ctx, 'tsv'), 'Exporting TSV…'],
    ['HTML', (ctx: never) => handleExportHtml(ctx), 'Exporting HTML…'],
  ] as const) {
    it(`File › Export ${label} shows its status and paints it before the sheet is read`, async () => {
      const paint = holdFrames()
      const events: string[] = []
      const done = run(exportContext(events) as never)
      await Promise.resolve()
      expect(events).toEqual([`status: ${busy}`])
      await paint()
      await done
      // the read runs under the busy status, and an export with nothing to write clears it
      expect(events).toEqual([`status: ${busy}`, `work (status: ${busy})`, 'status: '])
    })
  }

  it('Save As CSV, TSV or JSON shows its status and paints it before the sheet is read', async () => {
    const paint = holdFrames()
    const events: string[] = []
    const ctx = exportContext(events)
    const done = withSaveStatus(ctx, 'json', () =>
      ctx.univerRef.current.univerAPI.getActiveWorkbook(),
    )
    await Promise.resolve()
    expect(events).toEqual(['status: Saving as JSON…'])
    await paint()
    expect(await done).toBeNull()
    expect(events).toEqual([
      'status: Saving as JSON…',
      'work (status: Saving as JSON…)',
      'status: ',
    ])
  })
})
