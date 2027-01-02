// SPDX-License-Identifier: Apache-2.0
import type { JSONContent } from '@tiptap/core'
import type { OfficeFile } from '@gladoffice/platform'
import { sameBytes } from '@gladoffice/platform/same-bytes'
import {
  importMarkdownFile,
  exportMarkdownFile,
  type MarkdownDiagnostic,
  type MarkdownImportResult,
  type MarkdownSource,
} from '../renderer/markdown-files'

export { MarkdownKeymap } from '../renderer/markdown-keymap'

type Imported = Extract<MarkdownImportResult, { ok: true }>
export interface MarkdownInitialization {
  file: Pick<OfficeFile, 'id' | 'name'>
  docxBytes: Uint8Array
  parsed: Imported['parsed']
  document: Imported['document']
  /** Check at async boundaries and before replacing content or the clean baseline. */
  isCurrent(): boolean
}
interface MarkdownSessionPort {
  /** Install prepared DOCX state and enriched content together under the loading guard. */
  initializeDocx(input: MarkdownInitialization): Promise<boolean>
  readDocument(): JSONContent | null
}
export interface MarkdownSessionAdapter {
  importFile: typeof importMarkdownFile
  exportFile: typeof exportMarkdownFile
}
interface MarkdownSessionFailure {
  ok: false
  reason: 'diagnostics' | 'stale' | 'disposed' | 'not-ready'
  diagnostics: MarkdownDiagnostic[]
}
/** Opaque identity: only the originating session can adopt this captured snapshot. */
export interface MarkdownSaveReceipt {
  readonly id: string
}
type MarkdownCapture =
  | MarkdownSessionFailure
  | {
      ok: true
      file: OfficeFile
      receipt: MarkdownSaveReceipt
      diagnostics: MarkdownDiagnostic[]
    }
interface OpenState {
  file: OfficeFile
  source: MarkdownSource
  baseline: string
  /** the document as read from the file; `baseline` is the last saved one, losses and all */
  opened: string
  diagnostics: MarkdownDiagnostic[]
  revision: number
  /** the kinds of formatting the file's format is known to hold (`holdsDocument`) */
  held?: Set<string>
}
interface CapturedState {
  owner: OpenState
  generation: number
  revision: number
  document: string
  file: OfficeFile
  diagnostics: MarkdownDiagnostic[]
}
const copyFile = (file: OfficeFile): OfficeFile => ({ ...file, bytes: file.bytes.slice() })
/** what names a place in the opened Word package or says how an edit was made, not what is shown */
const BOOKKEEPING = new Set([
  'markdown',
  'markdownId',
  'docxIndex',
  'numId',
  'aiChanged',
  'bidiInferred',
  'originalStructure',
  'originalFormatting',
  'originalRows',
  'rawTcPr',
])
/** values that show what an attribute that is not set shows */
const UNSET = new Set<unknown>([null, false, 0, 'left'])
const valueOf = (value: unknown) =>
  JSON.stringify(value, (key, part: unknown) =>
    BOOKKEEPING.has(key) || UNSET.has(part) ? undefined : part,
  )
/** the kinds of node and formatting in a block, each with where it stands */
function kindsOf(node: JSONContent, parent = '', kinds: string[] = []): string[] {
  const place = `${parent}>${node.type}`
  for (const { type, attrs } of [{ type: '', attrs: node.attrs }, ...(node.marks ?? [])]) {
    kinds.push(`${place} ${type}`)
    for (const [key, value] of Object.entries(attrs ?? {}))
      if (!BOOKKEEPING.has(key) && !UNSET.has(value))
        kinds.push(`${place} ${type} ${key} ${typeof value === 'object' ? valueOf(value) : value}`)
  }
  for (const child of node.content ?? []) kindsOf(child, node.type, kinds)
  return kinds
}
/** the blocks with a kind of formatting not in `held`, one for each; a list item with its list */
function unproven(
  blocks: JSONContent[],
  held: Set<string>,
): { blocks: JSONContent[]; kinds: Set<string> } {
  const kinds = new Set<string>()
  const chosen = new Set<number>()
  blocks.forEach((block, index) => {
    const fresh = kindsOf(block).filter((kind) => !held.has(kind) && !kinds.has(kind))
    if (!fresh.length) return
    for (const kind of fresh) kinds.add(kind)
    chosen.add(index)
    if (block.type !== 'docListItem') return
    for (const step of [-1, 1])
      for (let at = index + step; blocks[at]?.type === 'docListItem'; at += step) chosen.add(at)
  })
  return { blocks: blocks.filter((_, index) => chosen.has(index)), kinds }
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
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
        const opened = JSON.stringify(document)
        state = {
          file: original,
          source: clone(imported.source),
          baseline: opened,
          opened,
          diagnostics: clone(imported.diagnostics),
          revision: 0,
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

    /**
     * Whether the file's format holds the open document: a text format drops formatting it has no
     * form for, and not every loss has a diagnostic. What the opened file had is held; a block
     * with another kind of formatting is written and read back, once for each kind, as reading a
     * whole long file takes seconds. `asOpen`: what was read as the editor holds it, its schema's
     * defaults filled in.
     */
    async holdsDocument(asOpen: (read: JSONContent) => JSONContent): Promise<boolean> {
      const owner = state
      const open = owner && currentDocument(owner)
      // a session with no document, or an unedited one, has nothing to lose: `serialize` answers
      if (!open || JSON.stringify(open) === owner.baseline) return true
      owner.held ??= new Set(
        (JSON.parse(owner.opened) as JSONContent).content?.flatMap((block) => kindsOf(block)),
      )
      const { blocks, kinds } = unproven(open.content ?? [], owner.held)
      if (!blocks.length) return true
      const written = await adapter.exportFile({ ...open, content: blocks }, clone(owner.source))
      const read = written.ok && (await adapter.importFile(written.bytes))
      if (!read || !read.ok) return false
      // a name or a border the reader adds is no loss
      const back = new Set((asOpen(read.document).content ?? []).flatMap((block) => kindsOf(block)))
      for (const kind of kinds) if (!back.has(kind)) return false
      for (const kind of kinds) owner.held.add(kind)
      return true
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
        !currentDocument(state) ||
        !sameBytes(file.bytes, capture.file.bytes)
      )
        return false
      state.file = copyFile(file)
      state.baseline = capture.document
      state.diagnostics = clone(capture.diagnostics)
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
