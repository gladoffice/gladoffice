// SPDX-License-Identifier: Apache-2.0
// Save As in another format (docs/spec/docs-format-entry.md), moved out of the mount.
import type { Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocumentController } from '../renderer/document-controller.svelte'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import type { DecryptedDocx } from './docx-crypto'
import type { createDocsSaveCounter } from './docs-save-counter'
import {
  docsMimeType,
  isDocsFamily,
  type DocsConversionRequest,
  type DocsConversionResult,
  type DocsFormat,
} from './docs-formats'
import { encodeDocsAs, savedName } from './save-as'
import type { createSession } from './shared'

/** What the mount lends the capture; getters read its current state. */
export interface CaptureAsMount {
  session: ReturnType<typeof createSession>
  sourceFormat: DocsFormat
  /** the change counter a capture reads with its snapshot (One save contract) */
  changes: ReturnType<typeof createDocsSaveCounter>
  controller(): DocumentController | undefined
  disposed(): boolean
  encryption(): DecryptedDocx | null
  language(): Lang
  waitUntilReady(): Promise<void>
  closedError(): Error
  localized(error: unknown): unknown
  reportFormat(items: MarkdownDiagnostic[]): void
  diagnosticDetails(items: MarkdownDiagnostic[]): string
  convert(
    request: Omit<DocsConversionRequest, 'signal' | 'onProgress'>,
    visible: boolean,
    keepAlive?: () => void,
  ): Promise<DocsConversionResult>
}

/**
 * Save As in another format (docs/spec/docs-format-entry.md): the current document
 * encoded as `target`. Nothing is remembered for adoption: the shell reopens the
 * saved file (or keeps this tab, for a text type written as a copy), and an
 * acknowledgement in another format never relabels this session.
 */
export async function captureAs(mount: CaptureAsMount, target: DocsFormat, keepAlive?: () => void) {
  const { session, sourceFormat, closedError } = mount
  await mount.waitUntilReady()
  const controller = mount.controller()
  if (mount.disposed() || !controller) throw closedError()
  await controller.prepareSave()
  if (mount.disposed()) throw closedError()
  const owner = controller.doc?.parsed
  const name = savedName(
    session.file ? session.name : (controller.doc?.fileName ?? session.name),
    target,
  )
  // encodeDocsAs reads the body, its settings, Info or the file as it is called, before it
  // awaits: with the counter, at once (snapshot first); input still being typed in commits first
  return mount.changes.capture(
    () =>
      encodeDocsAs(target, {
        title: name.replace(/\.[^.]+$/, ''),
        docx: async () =>
          isDocsFamily(sourceFormat) &&
          session.file &&
          !controller.hasUnsavedChanges &&
          !mount.encryption()
            ? session.file.bytes
            : (await controller.snapshotSave()()).bytes,
        document: () => controller.editor.getJSON(),
        styles: () => controller.ribbonStyles,
        info: () => controller.fileCtxRef.current.docInfo ?? null,
        convert: (format, bytes) =>
          mount.convert(
            {
              direction: 'export',
              format,
              bytes,
              isCurrent: () => !mount.disposed() && mount.controller()?.doc?.parsed === owner,
            },
            true,
            keepAlive,
          ),
      }),
    async (encoding) => {
      const encoded = await encoding.catch((error: unknown) => {
        throw mount.localized(error)
      })
      if (mount.disposed()) throw closedError()
      return encodedFile(mount, encoded, { id: session.id, name, target })
    },
  )
}

/** The capture of the encoded file: its notes travel with it, and the shell shows them. */
async function encodedFile(
  mount: CaptureAsMount,
  encoded: Awaited<ReturnType<typeof encodeDocsAs>>,
  { id, name, target }: { id: string; name: string; target: DocsFormat },
) {
  const { closedError } = mount
  mount.reportFormat(encoded.diagnostics)
  // the shell reopens the tab on the saved file or writes a copy
  const notes = encoded.diagnostics.length
    ? [
        translate(mount.language(), 'appDocsFormatWarning', {
          details: mount.diagnosticDetails(encoded.diagnostics),
        }),
      ]
    : []
  let bytes = encoded.bytes
  const encryption = mount.encryption()
  if (encryption && isDocsFamily(target)) bytes = await encryption.encrypt(bytes)
  else if (encryption)
    notes.push(translate(mount.language(), 'appDocsSavedWithoutPassword', { format: target }))
  if (mount.disposed()) throw closedError()
  return {
    id,
    name,
    bytes: bytes.slice(),
    mimeType: docsMimeType(target),
    lastModified: Date.now(),
    ...(notes.length ? { notices: notes } : {}),
  }
}
