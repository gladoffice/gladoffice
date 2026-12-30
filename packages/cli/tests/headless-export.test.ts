// SPDX-License-Identifier: Apache-2.0
// The headless export's watch (docs/spec/conversions.md, Headless exports): only the
// no-progress window stops an export, never a slow answer to the progress question.
import { join } from 'node:path'
import { createDocument, createText } from '@gladoffice/artboard/utils/factory'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runPageExport } from '../src/formats/headless-export'
import * as diagrams from '../src/formats/diagrams'
import { run, tempDir, writeGladFile } from './helpers'

it('slide PDF reports Calibri in Carlito and Arial in Liberation Sans', async () => {
  const doc = createDocument({ width: 640, height: 360 })
  doc.pages[0]!.elements = ['Calibri', 'Arial'].map((fontFamily) => createText({ fontFamily }))
  const file = await writeGladFile(join(tempDir(), 'slides.glad'), { ...doc, kind: 'deck' })
  using _find = vi.spyOn(diagrams, 'findBrowser').mockReturnValue('browser')
  using _launch = vi.spyOn(diagrams.DiagramBrowser, 'launch').mockResolvedValue({
    evaluate: async (call: string) =>
      call.startsWith('gladofficeExportPdf')
        ? { pages: 1, missingFonts: [], pictureTexts: [] }
        : [],
    close() {},
  } as unknown as diagrams.DiagramBrowser)
  const result = await run(['convert', file, '--to', 'pdf', '--json'])
  expect(result.code, result.stdout).toBe(0)
  const { detail, warnings } = result.json()
  expect(detail.fonts.missing).toEqual([
    { family: 'Arial', fallback: 'Liberation Sans' },
    { family: 'Calibri', fallback: 'Carlito' },
  ])
  expect(warnings[0].message).toMatch(/Liberation Sans.*Carlito/)
})

afterEach(() => {
  vi.useRealTimers()
})

/** a page whose export ends at `endMs` and whose progress answers take `answerMs` */
function page(endMs: number, answerMs: number) {
  let frame = 0
  const later = <T>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms))
  return {
    evaluate: (expr: string) =>
      expr === 'gladofficeExportProgress()'
        ? later(answerMs, { done: ++frame, total: 100 })
        : later(endMs, { ok: true }),
    // as DiagramBrowser.limit: no answer within `ms` is an error
    limit: <T>(work: Promise<T>, ms = 15_000) =>
      Promise.race([
        work,
        new Promise<never>((_, no) =>
          setTimeout(() => no(new Error('the browser did not answer')), ms),
        ),
      ]),
  } as unknown as diagrams.DiagramBrowser
}

describe('headless export watch', () => {
  it('a page answering after more than 10 s still completes', async () => {
    vi.useFakeTimers()
    const run = runPageExport<{ ok: boolean; bytes?: number }>(
      page(60_000, 15_000),
      'gladofficeExportMp4()',
    )
    await vi.advanceTimersByTimeAsync(61_000)
    await expect(run).resolves.toMatchObject({ made: { ok: true } })
  })

  it('an export without progress for the stall window fails', async () => {
    vi.useFakeTimers()
    const run = runPageExport(page(10_000_000, 10_000_000), 'gladofficeExportMp4()', {
      stallMs: 30_000,
    })
    const failed = expect(run).rejects.toThrow('made no progress for 30 s')
    await vi.advanceTimersByTimeAsync(40_000)
    await failed
  })
})
