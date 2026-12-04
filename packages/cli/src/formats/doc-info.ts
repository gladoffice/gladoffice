// SPDX-License-Identifier: Apache-2.0
// Document properties › Info for outside agents (docs/spec/document-info.md, Agents): the
// setDocumentInfo op of docs, sheet and slides apply, written into the file each command
// saves. Its entry, check and patch are the shared ones (@gladoffice/gladformat/metadata-op)
// that every domain's catalog and the in-app agents use.
import {
  OFFICE_INFO_FIELDS,
  cleanDocInfo,
  type DocInfo,
} from '@gladoffice/ooxml-repair/doc-info-fields'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import {
  INFO_OP,
  infoOpEntry,
  infoOpError,
  infoOpPatch,
  patchInfo,
  type InfoOpOptions,
} from '@gladoffice/gladformat/metadata-op'
import type { OpEntry } from '../op-catalog'
import { reindex, type OpAttempt } from '../batch'
import { classifyOpError, opFailure, type OpFailure } from '../op-errors'

export const DOC_INFO_OP = INFO_OP

/**
 * Which fields a domain's Info has: Office's (docs, sheet, slides, design: the common
 * metadata plus subject, category and company) or the common metadata only (svg).
 */
export type InfoFields = 'office' | 'common'

const OPTIONS: Record<InfoFields, InfoOpOptions> = {
  office: { extra: OFFICE_INFO_FIELDS },
  common: {
    elsewhere: (key) =>
      (OFFICE_INFO_FIELDS as readonly string[]).includes(key)
        ? 'only Office documents and designs have it'
        : undefined,
  },
}

/** The op's catalog entry in `group` of a domain. */
export const docInfoEntry = (group: string, fields: InfoFields = 'office'): OpEntry =>
  infoOpEntry(
    group,
    fields === 'office'
      ? "the file's Info (File › Document properties), the common metadata of every GladOffice format plus Office's subject, category and company; `read` gives it as detail.info"
      : "the file's Info, the common metadata of every GladOffice format; `read` gives it as info",
    OPTIONS[fields],
  )

export const isDocInfoOp = (op: unknown): op is Record<string, unknown> =>
  !!op && typeof op === 'object' && (op as { op?: unknown }).op === DOC_INFO_OP

/** Why a setDocumentInfo op is refused, or null (also for any other op). */
export const docInfoError = (op: unknown, fields: InfoFields = 'office'): string | null =>
  isDocInfoOp(op) ? infoOpError(op, OPTIONS[fields]) : null

/** The batch's setDocumentInfo ops that are refused, by their index in it. */
export const docInfoFailures = (
  ops: readonly unknown[],
  fields: InfoFields = 'office',
): OpFailure[] =>
  ops.flatMap((op, index) => {
    const error = docInfoError(op, fields)
    return error ? [classifyOpError(index, DOC_INFO_OP, error)] : []
  })

/** The fields the valid setDocumentInfo ops of a batch set, in order; undefined without one. */
export function docInfoPatch(
  ops: readonly unknown[],
  fields: InfoFields = 'office',
): DocInfo | undefined {
  const valid = ops.filter(
    (op): op is Record<string, unknown> => isDocInfoOp(op) && !docInfoError(op, fields),
  )
  if (!valid.length) return undefined
  return Object.assign({}, ...valid.map(infoOpPatch)) as DocInfo
}

/** `info` with `patch` over it, without its emptied fields. */
export const patchedInfo = (info: DocInfo | undefined, patch: DocInfo): DocInfo =>
  patchInfo(info, patch, OFFICE_INFO_FIELDS)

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

/** The warning codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DOC_INFO_WARNING_CODES = ['info_not_kept'] as const

/** where each Office kind keeps the whole Info */
const KEEPS_INFO = { docx: 'gladdoc', xlsx: 'gladsheet', pptx: 'glad' } as const

/** how a deck gets to `.glad`: the CLI's slides commands write PowerPoint only */
export const GLAD_DECK_HINT =
  'open the deck in GladOffice Slides, save it as .glad, then set the Info there (or with `gladoffice design apply` on the .glad)'

/**
 * The fields a setDocumentInfo `patch` set that the written file does not keep as set (`saved`,
 * the Info read back from it; `info`, the Info the patch asked for), said as the warning
 * `info_not_kept` (docs/spec/document-info.md, Agents): a docx, xlsx or pptx holds no license,
 * licenseText, source, roles, further languages or keywords with a comma.
 */
export function warnInfoNotKept(
  warn: (w: { code: string; message: string; suggestion?: string }) => void,
  kind: keyof typeof KEEPS_INFO,
  patch: DocInfo,
  info: DocInfo,
  saved: DocInfo,
): void {
  const wanted = cleanDocInfo(info) as Record<string, unknown>
  const held = cleanDocInfo(saved) as Record<string, unknown>
  const lost = Object.keys(patch).filter(
    (key) => JSON.stringify(wanted[key]) !== JSON.stringify(held[key]),
  )
  if (!lost.length) return
  warn({
    code: 'info_not_kept',
    message: `.${kind} does not keep the Info's ${lost.join(', ')} as set; detail.info is what it holds`,
    suggestion:
      kind === 'pptx'
        ? `to keep them, ${GLAD_DECK_HINT}`
        : `save as .${KEEPS_INFO[kind]} to keep them`,
  })
}

/** An op batch attempt (batch.ts runApplyBatch) with its setDocumentInfo ops checked and left out of `attempt`. */
export async function withoutDocInfo<R>(
  ops: unknown[],
  attempt: (ops: unknown[]) => Promise<OpAttempt<R>>,
  fields: InfoFields = 'office',
): Promise<OpAttempt<R>> {
  const [refused] = docInfoFailures(ops, fields)
  if (refused) return { failure: refused }
  const at = ops.flatMap((op, index) => (isDocInfoOp(op) ? [] : [index]))
  const r = await attempt(at.map((index) => ops[index]))
  if (!r.failure) return r
  const failure = opFailure(r.failure)
  const index = at[failure.index]
  return { failure: index === undefined ? failure : reindex(failure, failure.index, index) }
}
