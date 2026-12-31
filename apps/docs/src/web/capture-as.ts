// SPDX-License-Identifier: Apache-2.0
// Save As in another format (docs/spec/docs-format-entry.md), moved out of the mount.
import { flushSync } from 'svelte'
import type { Lang } from '@gladoffice/i18n'
import type { OfficeFile } from '@gladoffice/platform'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocumentController } from '../renderer/document-controller.svelte'
import type { MarkdownDiagnostic } from '../renderer/markdown-files'
import type { DecryptedDocx } from '@gladoffice/docs-core/docx-crypto'
import {
  docsMimeType,
  isDocsFamily,
  type DocsConversionRequest,
  type DocsConversionResult,
  type DocsFormat,
} from './docs-formats'
import { fontFormats, savedName } from './save-as'
import { encodeDocsAs } from './save-encode'
import { infoToSave, removesPersonalInfo } from '../renderer/doc-state'
import { settingsEdited } from '../renderer/doc-dirty'
import type { createMarkdownSession } from './markdown-session'
import type { createSession } from './shared'

/** What the mount lends the capture; getters read its current state. */
export interface CaptureAsMount {
  session: ReturnType<typeof createSession>
  sourceFormat: DocsFormat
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

type MarkdownSession = ReturnType<typeof createMarkdownSession>

/**
 * The recovery copy of a text file (docs/spec/quality.md, Recovery copies): a Word document where
 * the file's format does not hold the document that is open, which is asked first, so that a long
 * one is not written twice.
 */
export async function textRecoveryCopy(
  mount: CaptureAsMount,
  markdown: MarkdownSession,
  onSnapshot?: () => void,
): Promise<OfficeFile | undefined> {
  const controller = mount.controller()
  if (!controller) return undefined
  const { schema } = controller.editor
  if (
    !settingsEdited(controller.fileCtxRef.current) &&
    (await markdown.holdsDocument((read) => schema.nodeFromJSON(read).toJSON()))
  ) {
    const capture = await markdown.serialize()
    if (capture.ok) {
      mount.reportFormat(capture.diagnostics)
      return capture.file
    }
    if (capture.reason !== 'diagnostics') return undefined
  }
  const { bytes } = await controller.serializeDocument({
    recovery: true,
    dropControls: true,
    onSnapshot,
  })
  return {
    id: mount.session.id,
    name: savedName(mount.session.name, 'docx'),
    bytes,
    mimeType: docsMimeType('docx'),
    lastModified: Date.now(),
    asNew: true,
  }
}

/**
 * Save As in another format (docs/spec/docs-format-entry.md): the current document
 * encoded as `target`. Nothing is remembered for adoption: the shell reopens the
 * saved file (or keeps this tab, for a text type written as a copy), and an
 * acknowledgement in another format never relabels this session.
 */
export async function captureAs(
  mount: CaptureAsMount,
  target: DocsFormat,
  keepAlive?: () => void,
  /** called in the same step as the document is read (shell.md, Save state) */
  onSnapshot?: () => void,
) {
  const { session, sourceFormat, closedError } = mount
  await mount.waitUntilReady()
  const controller = mount.controller()
  if (mount.disposed() || !controller) throw closedError()
  flushSync(() => window.dispatchEvent(new Event('ai-docs-commit-tables')))
  const owner = controller.doc?.parsed
  const name = savedName(
    session.file ? session.name : (controller.doc?.fileName ?? session.name),
    target,
  )
  let unembedded: string[] | undefined
  const encoded = await encodeDocsAs(target, {
    title: name.replace(/\.[^.]+$/, ''),
    // the encoder reads the document through one of these, once: the revision is read with
    // it; Info or styles read after it can only hold more (the safe direction)
    docx: async () => {
      // the file's own bytes, unless the save would scrub them (they may still name the author)
      if (
        isDocsFamily(sourceFormat) &&
        session.file &&
        !mount.controller()!.hasUnsavedChanges &&
        !mount.encryption() &&
        !removesPersonalInfo(mount.controller()!.fileCtxRef.current)
      ) {
        onSnapshot?.()
        return session.file.bytes
      }
      if (fontFormats.has(target)) unembedded = []
      return (await controller.serializeDocument({ onSnapshot, left: unembedded })).bytes
    },
    document: () => {
      const document = mount.controller()!.editor.getJSON()
      onSnapshot?.()
      return document
    },
    notes: () => {
      const { footnotes, endnotes } = mount.controller()!.fileCtxRef.current
      return { footnote: footnotes, endnote: endnotes }
    },
    styles: () => mount.controller()!.ribbonStyles,
    numbering: () => mount.controller()!.editor.storage.listNumbering,
    info: () => infoToSave(mount.controller()!.fileCtxRef.current) ?? null,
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
  }).catch((error: unknown) => {
    throw mount.localized(error)
  })
  if (mount.disposed()) throw closedError()
  mount.reportFormat(encoded.diagnostics)
  // the shell reopens the tab on the saved file or writes a copy: the notes travel
  // with the capture and the shell shows them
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
    id: session.id,
    name,
    bytes: bytes.slice(),
    mimeType: docsMimeType(target),
    lastModified: Date.now(),
    unembedded,
    ...(notes.length ? { notices: notes } : {}),
  }
}
