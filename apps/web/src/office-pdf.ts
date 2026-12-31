// SPDX-License-Identifier: Apache-2.0
/**
 * Word, Excel or PowerPoint to PDF for an island editor (`EditorContext.convertToPdf`;
 * docs/spec/shell.md, Office files to PDF). The file opens in its own editor in a hidden
 * frame inside the asking frame (`hidden-editor.ts`), and that editor's PDF export comes
 * back. Loaded on first use.
 */
import type { EditorKind, OfficeFile } from '@gladoffice/platform'
import type { Lang } from '@gladoffice/i18n'
import { fileKind } from './file-kind'
import { HiddenEditorError, openHidden } from './hidden-editor'
import { setLanguage, t } from './i18n/runtime.svelte'
import './i18n/en-late'

interface ConvertToPdfOptions {
  signal?: AbortSignal
  onProgress?(done: number, total: number): void
}

interface ConvertToPdfSetup {
  /** the interface language: the nested editor's and the error messages' */
  lang: Lang
  /** how long the editor may take to load and open the file (default 3 minutes) */
  mountTimeoutMs?: number
  /** how long to keep asking an editor that says it is not ready or busy (default 2 minutes) */
  exportWaitMs?: number
  /** the pause before asking again (default 500 ms) */
  retryMs?: number
}

const OFFICE_KINDS: readonly EditorKind[] = ['docs', 'sheets', 'slides']

const pdfName = (name: string) => `${name.replace(/\.[^./\\]*$/, '') || name}.pdf`
/** A PDF's bytes: the editor's reply is checked, not trusted. */
const isPdf = (bytes: unknown): bytes is Uint8Array =>
  Object.prototype.toString.call(bytes) === '[object Uint8Array]' &&
  (bytes as Uint8Array).length > 4 &&
  String.fromCharCode(...(bytes as Uint8Array).subarray(0, 5)) === '%PDF-'

export async function convertOfficeToPdf(
  file: OfficeFile,
  options: ConvertToPdfOptions = {},
  setup: ConvertToPdfSetup,
): Promise<OfficeFile> {
  const { signal } = options
  if (signal?.aborted) throw new DOMException('The conversion was cancelled.', 'AbortError')
  await setLanguage(setup.lang)
  const kind = fileKind(file.name, file.mimeType)
  if (!kind || !OFFICE_KINDS.includes(kind))
    throw new Error(t('convertToPdfUnsupported', { name: file.name }))
  const failed = (error: string) =>
    new Error(t('convertToPdfFailed', { name: file.name, error: error || t('editorLoadFailed') }))
  // the editor's own reasons, in the user's language
  const worded = (error: unknown) =>
    error instanceof HiddenEditorError
      ? error.reason === 'timeout'
        ? new Error(t('convertToPdfTimeout', { name: file.name }))
        : failed(error.message)
      : error instanceof DOMException && error.name === 'AbortError'
        ? error
        : failed(error instanceof Error ? error.message : String(error))
  let editor: Awaited<ReturnType<typeof openHidden>> | undefined
  try {
    editor = await openHidden(file, kind, {
      lang: setup.lang,
      ...(signal ? { signal } : {}),
      ...(setup.mountTimeoutMs !== undefined ? { mountTimeoutMs: setup.mountTimeoutMs } : {}),
      ...(setup.exportWaitMs !== undefined ? { waitMs: setup.exportWaitMs } : {}),
      ...(setup.retryMs !== undefined ? { retryMs: setup.retryMs } : {}),
    })
    const pdf = await editor.exportAs('pdf', (done, total) => {
      if (total !== undefined) options.onProgress?.(done, total)
    })
    if (!isPdf(pdf?.bytes)) throw failed('')
    return {
      id: crypto.randomUUID(),
      name: pdfName(file.name),
      bytes: pdf.bytes,
      mimeType: 'application/pdf',
      lastModified: Date.now(),
    }
  } catch (error) {
    throw worded(error)
  } finally {
    void editor?.dispose()
  }
}
