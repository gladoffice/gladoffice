// SPDX-License-Identifier: Apache-2.0
// Document properties › Info for outside agents (docs/spec/document-info.md, CLI and MCP):
// the setDocumentInfo op of docs, sheet, slides and design apply. It sets the file's
// properties, not the document's content, so no engine runs it: each apply command takes its
// fields from the batch and writes them into the file it saves.
import {
  DOC_INFO_FIELDS,
  cleanDocInfo,
  type DocInfo,
} from '@gladoffice/ooxml-repair/doc-info-fields'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import { signatureFromSchema, type JsonSchema, type OpEntry } from '../op-catalog'
import { reindex, type OpAttempt } from '../batch'
import { classifyOpError, opFailure, unknownFieldError, type OpFailure } from '../op-errors'

export const DOC_INFO_OP = 'setDocumentInfo'

const SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    op: { const: DOC_INFO_OP },
    ...Object.fromEntries(
      DOC_INFO_FIELDS.map((field) => [
        field,
        { type: 'string', description: `the ${field}; "" removes it` },
      ]),
    ),
  },
  required: ['op'],
}

/** The op's catalog entry in `group` of a domain. */
export const docInfoEntry = (group: string): OpEntry => ({
  op: DOC_INFO_OP,
  group,
  signature: signatureFromSchema(SCHEMA),
  note: "the file's Info (File › Document properties): the fields given are set, an empty string removes one, the others stay; `read` gives it as detail.info",
  schema: SCHEMA,
})

export const isDocInfoOp = (op: unknown): op is Record<string, unknown> =>
  !!op && typeof op === 'object' && (op as { op?: unknown }).op === DOC_INFO_OP

/** Why a setDocumentInfo op is refused, or null (also for any other op). */
export function docInfoError(op: unknown): string | null {
  if (!isDocInfoOp(op)) return null
  const unknown = unknownFieldError(DOC_INFO_OP, op, DOC_INFO_FIELDS)
  if (unknown) return unknown
  const bad = DOC_INFO_FIELDS.find((field) => field in op && typeof op[field] !== 'string')
  return bad ? `${DOC_INFO_OP}: ${bad} must be a string ("" removes it)` : null
}

/** The batch's setDocumentInfo ops that are refused, by their index in it. */
export const docInfoFailures = (ops: readonly unknown[]): OpFailure[] =>
  ops.flatMap((op, index) => {
    const error = docInfoError(op)
    return error ? [classifyOpError(index, DOC_INFO_OP, error)] : []
  })

/** The fields the valid setDocumentInfo ops of a batch set, in order; undefined without one. */
export function docInfoPatch(ops: readonly unknown[]): DocInfo | undefined {
  const valid = ops.filter(
    (op): op is Record<string, unknown> => isDocInfoOp(op) && !docInfoError(op),
  )
  if (!valid.length) return undefined
  return Object.assign({}, ...valid.map(({ op: _, ...fields }) => fields)) as DocInfo
}

/** `info` with `patch` over it, without its emptied fields. */
export const patchedInfo = (info: DocInfo | undefined, patch: DocInfo): DocInfo =>
  cleanDocInfo({ ...info, ...patch })

/**
 * A docx, xlsx or pptx with `patch` over the Info of `base` (the file as it was read, by
 * default `bytes`); the same bytes without a patch.
 */
export async function withInfoPatch(
  bytes: Uint8Array,
  kind: 'docx' | 'xlsx' | 'pptx',
  patch: DocInfo | undefined,
  base: Uint8Array = bytes,
): Promise<Uint8Array> {
  return patch ? writeDocInfo(bytes, kind, patchedInfo(readDocInfo(base), patch)) : bytes
}

/** An op batch attempt (batch.ts runApplyBatch) with its setDocumentInfo ops checked and left out of `attempt`. */
export async function withoutDocInfo<R>(
  ops: unknown[],
  attempt: (ops: unknown[]) => Promise<OpAttempt<R>>,
): Promise<OpAttempt<R>> {
  const [refused] = docInfoFailures(ops)
  if (refused) return { failure: refused }
  const at = ops.flatMap((op, index) => (isDocInfoOp(op) ? [] : [index]))
  const r = await attempt(at.map((index) => ops[index]))
  if (!r.failure) return r
  const failure = opFailure(r.failure)
  const index = at[failure.index]
  return { failure: index === undefined ? failure : reindex(failure, failure.index, index) }
}
