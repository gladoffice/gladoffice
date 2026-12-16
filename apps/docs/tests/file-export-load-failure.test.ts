// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Nothing spins forever: an export whose code cannot load (offline
// before it was cached) says so instead of leaving "Exporting…" in the status line.
import { expect, it, vi } from 'vitest'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { exportEpub, exportHtml, exportImages } from '../src/renderer/file-export'
import type { FileActionContext } from '../src/renderer/file-actions'

vi.mock('../src/renderer/file-export-more', () => {
  throw new TypeError('Failed to fetch dynamically imported module')
})

it('an HTML, EPUB or images export whose code fails to load says it failed', async () => {
  for (const [run, key] of [
    [exportHtml, 'appExportHtmlFailed'],
    [exportEpub, 'appExportEpubFailed'],
    [exportImages, 'appExportImagesFailed'],
  ] as const) {
    const status: string[] = []
    const ctx = {
      doc: { fileName: 'Report.docx' },
      editor: { isDestroyed: false },
      setStatus: (text: string) => status.push(text),
    } as unknown as FileActionContext
    await expect((run as (c: FileActionContext) => Promise<boolean>)(ctx)).resolves.toBe(false)
    expect(status.at(-1)!.startsWith(t(key, { error: '' })), status.at(-1)).toBe(true)
  }
})
