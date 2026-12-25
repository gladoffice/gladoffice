// SPDX-License-Identifier: Apache-2.0
// setDocumentInfo in an Office editor's in-app agent (docs/spec/document-info.md, Agents):
// the shared Info op with Office's three fields, run alone in its call through the host's
// Document properties path (the session's Info choice: unsaved, not an undo step). Docs'
// apply_ops and Sheets' propose_operations use it. DOM-free.
import {
  INFO_OP,
  infoOpEntry,
  infoOpError,
  infoOpPatch,
  isInfoOp,
  patchInfo,
} from '@gladoffice/gladformat/metadata-op'
import { OFFICE_INFO_FIELDS, sameDocInfo, type DocInfo } from './doc-info-fields'

/** File › Document properties' Info, as the dialog reads and stores it. */
export interface DocInfoAccess {
  /** the Info chosen in this session, else the document's as opened (its reader loads on use) */
  read(): Promise<DocInfo>
  /** the Info chosen in this session, if any */
  chosen?(): DocInfo | null
  /** store a changed Info, as the dialog's OK: the document is unsaved, no undo step */
  choose(info: DocInfo): void
}

const OPTIONS = { extra: OFFICE_INFO_FIELDS }

/** the op's catalog entry, as the CLI's `guide docs` and `guide sheets` print it */
export const DOC_INFO_OP_ENTRY = infoOpEntry(
  'content',
  "the file's Info (File › Document properties), the common metadata of every GladOffice format plus Office's subject, category and company; `read` gives it as detail.info",
  OPTIONS,
)

const USAGE = `{ op: "${INFO_OP}", ${DOC_INFO_OP_ENTRY.signature.slice(1, -1)} }`

/** The op's line in an in-app guide; `call` is the tool that runs it, `context` the read that shows it. */
export const docInfoOpLine = (call: string, context: string): string =>
  `${USAGE}  // alone in its ${call} call; not an undo step (as the Document properties dialog). ${DOC_INFO_OP_ENTRY.note}; ${context} shows it as its Info line`

/** `ops` hold a setDocumentInfo (or `set_document_info`) */
export const hasDocInfoOp = (ops: unknown): boolean => Array.isArray(ops) && ops.some(isInfoOp)

/** The context's line for the Info, nothing when it has no field. */
export const docInfoContextLines = (info: DocInfo): string[] =>
  Object.keys(info).length ? [`Info: ${JSON.stringify(info)}`] : []

/**
 * A call's ops holding setDocumentInfo: alone in the call, checked, then stored through the
 * host over the Info it reads (the fields given set, the emptied removed, the others kept).
 */
export async function runDocInfoOps(
  ops: readonly unknown[],
  access: DocInfoAccess | undefined,
  { call, dryRun = false }: { call: string; dryRun?: boolean },
): Promise<{ output: string } | { error: string }> {
  const usage = `usage: ${USAGE}`
  if (ops.length !== 1)
    return {
      error: `${INFO_OP} runs alone: send it as the only op of its ${call} call; nothing was applied. ${usage}`,
    }
  const error = infoOpError(ops[0], OPTIONS)
  if (error) return { error: `op 0 (${INFO_OP}): ${error}. ${usage}` }
  if (!access) return { error: "the document's Info cannot be set here" }
  if (dryRun) return { output: `Dry run: 1 op(s) valid, nothing applied.\n${INFO_OP}` }
  const current = await access.read()
  const next = patchInfo(
    current,
    infoOpPatch(ops[0] as Record<string, unknown>),
    OFFICE_INFO_FIELDS,
  )
  if (sameDocInfo(next, current)) return { output: 'The Info already says this; nothing changed.' }
  access.choose(next)
  return { output: `Info set (written on save): ${JSON.stringify(next)}` }
}
