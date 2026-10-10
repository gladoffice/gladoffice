// SPDX-License-Identifier: Apache-2.0
import type { JSONContent } from '@tiptap/core'
import type { OfficeFile } from '@gladoffice/platform'
import {
  importMarkdownFile,
  exportMarkdownFile,
  type MarkdownDiagnostic,
  type MarkdownImportResult,
  type MarkdownSource,
} from '../renderer/markdown-files'

type Imported = Extract<MarkdownImportResult, { ok: true }>
export interface MarkdownInitialization {
  file: Pick<OfficeFile, 'id' | 'name'>
  docxBytes: Uint8Array
  parsed: Imported['parsed']
  document: Imported['document']
  /** Check at async boundaries and before replacing content or the clean baseline. */
  isCurrent(): boolean
}
export interface MarkdownSessionPort {
  /** Install prepared DOCX state and enriched content together under the loading guard. */
  initializeDocx(input: MarkdownInitialization): Promise<boolean>
  readDocument(): JSONContent | null
}
export interface MarkdownSessionAdapter {
  importFile: typeof importMarkdownFile
  exportFile: typeof exportMarkdownFile
}
export interface MarkdownSessionFailure {
  ok: false
  reason: 'diagnostics' | 'stale' | 'disposed' | 'not-ready'
  diagnostics: MarkdownDiagnostic[]
}
/** Opaque identity: only the originating session can adopt this captured snapshot. */
export interface MarkdownSaveReceipt {
  readonly id: string
}
export type MarkdownCapture =
  | MarkdownSessionFailure
  | {
      ok: true
      file: OfficeFile
      receipt: MarkdownSaveReceipt
      diagnostics: MarkdownDiagnostic[]
    }
export interface MarkdownSessionSnapshot {
  file: OfficeFile
  source: MarkdownSource
  document: JSONContent
  dirty: boolean
}
interface OpenState {
  file: OfficeFile
  source: MarkdownSource
  baseline: string
  diagnostics: MarkdownDiagnostic[]
  revision: number
  adoptedSequence: number
}
interface CapturedState {
  owner: OpenState
  generation: number
  revision: number
  sequence: number
  document: string
  file: OfficeFile
  diagnostics: MarkdownDiagnostic[]
}
const copyFile = (file: OfficeFile): OfficeFile => ({ ...file, bytes: file.bytes.slice() })
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, index) => value === b[index])
const failure = (
  reason: MarkdownSessionFailure['reason'],
  diagnostics: MarkdownDiagnostic[] = [],
): MarkdownSessionFailure => ({ ok: false, reason, diagnostics: clone(diagnostics) })

/** Markdown identity, byte preservation and save acknowledgement, independent of the DOCX host. */
export function createMarkdownSession(
  port: MarkdownSessionPort,
  adapter: MarkdownSessionAdapter = {
    importFile: importMarkdownFile,
    exportFile: exportMarkdownFile,
  },
) {
  let state: OpenState | null = null
  let generation = 0
  let sequence = 0
  let opening = false
  let disposed = false
  const receipts = new WeakMap<MarkdownSaveReceipt, CapturedState>()
  const obsolete = () => failure(disposed ? 'disposed' : 'stale')
  const currentDocument = (owner: OpenState): JSONContent | null => {
    const document = port.readDocument()
    return document?.attrs?.markdownId === owner.source.id ? document : null
  }

  return {
    async open(
      file: OfficeFile,
    ): Promise<MarkdownSessionFailure | { ok: true; diagnostics: MarkdownDiagnostic[] }> {
      if (disposed) return failure('disposed')
      const request = ++generation
      opening = true
      const isCurrent = () => !disposed && generation === request
      try {
        const original = copyFile(file)
        const imported = await adapter.importFile(original.bytes.slice())
        if (!isCurrent()) return obsolete()
        if (!imported.ok) return failure('diagnostics', imported.diagnostics)
        const initialized = await port.initializeDocx({
          file: { id: original.id, name: original.name },
          docxBytes: imported.docxBytes,
          parsed: imported.parsed,
          document: imported.document,
          isCurrent,
        })
        if (!isCurrent() || !initialized) return obsolete()
        const document = port.readDocument()
        if (document?.attrs?.markdownId !== imported.source.id) {
          state = null
          return failure('diagnostics', [
            { code: 'missing-metadata', severity: 'error', path: 'doc' },
          ])
        }
        state = {
          file: original,
          source: clone(imported.source),
          baseline: JSON.stringify(document),
          diagnostics: clone(imported.diagnostics),
          revision: 0,
          adoptedSequence: 0,
        }
        return { ok: true, diagnostics: clone(imported.diagnostics) }
      } catch (error) {
        if (!isCurrent()) return obsolete()
        throw error
      } finally {
        if (generation === request) opening = false
      }
    },

    get dirty(): boolean {
      if (disposed || opening || !state) return false
      const document = currentDocument(state)
      return document !== null && JSON.stringify(document) !== state.baseline
    },

    /** Copies retain source metadata beside the live document; they are never routed as .md bytes. */
    snapshot(): MarkdownSessionSnapshot | null {
      if (disposed || opening || !state) return null
      const document = currentDocument(state)
      if (!document) return null
      const json = JSON.stringify(document)
      return {
        file: copyFile(state.file),
        source: clone(state.source),
        document: JSON.parse(json) as JSONContent,
        dirty: json !== state.baseline,
      }
    },

    /** Also used for recovery. Producing bytes does not acknowledge persistence. */
    async serialize(): Promise<MarkdownCapture> {
      if (disposed) return failure('disposed')
      if (opening || !state) return failure('not-ready')
      const owner = state
      const request = generation
      const revision = owner.revision
      const document = port.readDocument()
      if (!document) return failure('not-ready')
      if (document.attrs?.markdownId !== owner.source.id) return failure('stale')
      const json = JSON.stringify(document)
      const captureSequence = ++sequence
      const isCurrent = () =>
        !disposed &&
        !opening &&
        generation === request &&
        state === owner &&
        owner.revision === revision &&
        currentDocument(owner) !== null
      try {
        let file = copyFile(owner.file)
        let diagnostics = clone(owner.diagnostics)
        if (json !== owner.baseline) {
          const exported = await adapter.exportFile(
            JSON.parse(json) as JSONContent,
            clone(owner.source),
          )
          if (!isCurrent()) return obsolete()
          if (!exported.ok) return failure('diagnostics', exported.diagnostics)
          file = { ...file, bytes: exported.bytes.slice(), lastModified: Date.now() }
          diagnostics = clone(exported.diagnostics)
        }
        const receipt: MarkdownSaveReceipt = Object.freeze({ id: crypto.randomUUID() })
        receipts.set(receipt, {
          owner,
          generation: request,
          revision,
          sequence: captureSequence,
          document: json,
          file: copyFile(file),
          diagnostics: clone(diagnostics),
        })
        return { ok: true, file, receipt, diagnostics }
      } catch (error) {
        if (!isCurrent()) return obsolete()
        throw error
      }
    },

    /** Call only after the platform confirms saving this receipt's exact bytes. */
    adoptSaved(file: OfficeFile, receipt: MarkdownSaveReceipt): boolean {
      const capture = receipts.get(receipt)
      if (
        disposed ||
        opening ||
        !capture ||
        capture.owner !== state ||
        capture.generation !== generation ||
        capture.revision !== state.revision ||
        capture.sequence <= state.adoptedSequence ||
        !currentDocument(state) ||
        !sameBytes(file.bytes, capture.file.bytes)
      )
        return false
      state.file = copyFile(file)
      state.baseline = capture.document
      state.diagnostics = clone(capture.diagnostics)
      state.adoptedSequence = capture.sequence
      state.revision++
      receipts.delete(receipt)
      return true
    },

    dispose(): void {
      disposed = true
      generation++
      state = null
    },
  }
}
