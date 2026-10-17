// @vitest-environment jsdom
// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, Render: the AI's render lays pages out in a frame of its
// own, so a print the user started keeps the shared print frame.
import { afterEach, expect, it, vi } from 'vitest'
import { preparePictureFrame, preparePrintFrame } from '../src/web/print-pages'
import type { WorkbookExportPdfRequest } from '../src/shared/desktop-api'

vi.mock('@gladoffice/fonts', () => ({ HOSTED: {} }))

const request: WorkbookExportPdfRequest = {
  fileName: 'Book1.pdf',
  html: '<!doctype html><html><head></head><body></body></html>',
  landscape: false,
  pageSize: 'A4',
  margins: { top: 0.75, bottom: 0.75, left: 0.7, right: 0.7 },
  scale: 1,
}
afterEach(() => document.body.replaceChildren())

it('a render frame never replaces or removes the print frame', async () => {
  // a print in progress: its frame stays until the next print or export
  const printing = document.createElement('iframe')
  printing.className = 'sheets-print'
  document.body.append(printing)
  // jsdom never loads srcdoc frames: the layout waits, which is all this checks
  void preparePictureFrame(request).catch(() => undefined)
  await vi.waitFor(() =>
    expect(document.querySelector('iframe.sheets-print-picture')).not.toBeNull(),
  )
  expect(printing.isConnected).toBe(true)
  // a new print replaces only the print frame, never a render's
  void preparePrintFrame(request).catch(() => undefined)
  expect(printing.isConnected).toBe(false)
  expect(document.querySelector('iframe.sheets-print-picture')).not.toBeNull()
  expect(document.querySelectorAll('iframe.sheets-print')).toHaveLength(1)
})
