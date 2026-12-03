// SPDX-License-Identifier: Apache-2.0
// Document properties › Info for outside agents (docs/spec/document-info.md, CLI and MCP):
// the setDocumentInfo op of docs, sheet, slides, design and audio apply. It sets the file's
// properties, not the document's content, so no engine runs it: each apply command takes its
// fields from the batch and writes them into the file it saves.
import {
  OFFICE_INFO_FIELDS,
  cleanDocInfo,
  type DocInfo,
} from '@gladoffice/ooxml-repair/doc-info-fields'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import {
  METADATA_FIELDS,
  METADATA_JSON_SCHEMA,
  readMetadata,
} from '@gladoffice/gladformat/metadata'
import { signatureFromSchema, type JsonSchema, type OpEntry } from '../op-catalog'
import { reindex, type OpAttempt } from '../batch'
import { classifyOpError, opFailure, unknownFieldError, type OpFailure } from '../op-errors'

export const DOC_INFO_OP = 'setDocumentInfo'

/** the older names of Info's fields (docs/format/README.md, Common metadata) */
const RENAMED: Record<string, string> = {
  author: 'use authors: [{name, role?}]',
  artist: 'use authors: [{name, role: "artist"}]',
  comments: 'use description',
  comment: 'use description',
}

/** A format's fields beside the common metadata: strings, each `""` to remove it. */
export interface InfoFields {
  /** the fields and what each is */
  fields: Readonly<Record<string, string>>
  /** the longest a field may be, in characters */
  maxLength?: number
  /** what the op does, for the op catalog */
  note: string
}

/** what the op does with the common fields, for every domain's note */
export const COMMON_NOTE =
  'the fields given are set, "" or [] removes one, the others stay; authors are {name, role?} with role author (default), composer, lyricist, arranger, artist, editor, translator or illustrator; license is an SPDX expression (licenseText for other terms or a URL); language is a list of BCP 47 tags, the primary first'

/** Office's subject, category and company: docs, sheet, slides and design */
export const OFFICE_INFO: InfoFields = {
  fields: Object.fromEntries(OFFICE_INFO_FIELDS.map((field) => [field, `the ${field}`])),
  note: `the file's Info (File › Document properties), the common metadata of every GladOffice format plus Office's subject, category and company: ${COMMON_NOTE}; \`read\` gives it as detail.info`,
}

const names = (extra: InfoFields) => [...METADATA_FIELDS, ...Object.keys(extra.fields)]

function schemaOf(extra: InfoFields): JsonSchema {
  return {
    type: 'object',
    properties: {
      op: { const: DOC_INFO_OP },
      ...Object.fromEntries(
        Object.entries(METADATA_JSON_SCHEMA.properties).map(([field, schema]) => [
          field,
          {
            ...schema,
            description:
              ('description' in schema ? `${schema.description}; ` : '') +
              (schema.type === 'array'
                ? '[] removes it (docs/format/README.md, Common metadata)'
                : '"" removes it'),
          },
        ]),
      ),
      ...Object.fromEntries(
        Object.entries(extra.fields).map(([field, words]) => [
          field,
          {
            type: 'string',
            ...(extra.maxLength ? { maxLength: extra.maxLength } : {}),
            description: `${words}; "" removes it`,
          },
        ]),
      ),
    },
    required: ['op'],
  }
}

/** The op's catalog entry in `group` of a domain. */
export function docInfoEntry(group: string, extra: InfoFields = OFFICE_INFO): OpEntry {
  const schema = schemaOf(extra)
  return {
    op: DOC_INFO_OP,
    group,
    signature: signatureFromSchema(schema),
    note: extra.note,
    schema,
  }
}

export const isDocInfoOp = (op: unknown): op is Record<string, unknown> =>
  !!op && typeof op === 'object' && (op as { op?: unknown }).op === DOC_INFO_OP

/** Why a setDocumentInfo op is refused, or null (also for any other op). */
export function docInfoError(op: unknown, extra: InfoFields = OFFICE_INFO): string | null {
  if (!isDocInfoOp(op)) return null
  const unknown = unknownFieldError(DOC_INFO_OP, op, names(extra), (key) => RENAMED[key])
  if (unknown) return unknown
  for (const field of Object.keys(extra.fields)) {
    if (!(field in op)) continue
    if (typeof op[field] !== 'string')
      return `${DOC_INFO_OP}: ${field} must be a string ("" removes it)`
    if (extra.maxLength && [...(op[field] as string)].length > extra.maxLength)
      return `${DOC_INFO_OP}: ${field} is longer than ${extra.maxLength} characters`
  }
  const bad: string[] = []
  readMetadata(op, (path) => bad.push(path))
  return bad.length
    ? `${DOC_INFO_OP}: ${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} not valid (strings, lists of strings; authors [{name, role?}]; license an SPDX expression; language a list of BCP 47 tags)`
    : null
}

/** The batch's setDocumentInfo ops that are refused, by their index in it. */
export const docInfoFailures = (
  ops: readonly unknown[],
  extra: InfoFields = OFFICE_INFO,
): OpFailure[] =>
  ops.flatMap((op, index) => {
    const error = docInfoError(op, extra)
    return error ? [classifyOpError(index, DOC_INFO_OP, error)] : []
  })

/** The fields the valid setDocumentInfo ops of a batch set, in order; undefined without one. */
export function docInfoPatch(
  ops: readonly unknown[],
  extra: InfoFields = OFFICE_INFO,
): DocInfo | undefined {
  const valid = ops.filter(
    (op): op is Record<string, unknown> => isDocInfoOp(op) && !docInfoError(op, extra),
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
  extra: InfoFields = OFFICE_INFO,
): Promise<OpAttempt<R>> {
  const [refused] = docInfoFailures(ops, extra)
  if (refused) return { failure: refused }
  const at = ops.flatMap((op, index) => (isDocInfoOp(op) ? [] : [index]))
  const r = await attempt(at.map((index) => ops[index]))
  if (!r.failure) return r
  const failure = opFailure(r.failure)
  const index = at[failure.index]
  return { failure: index === undefined ? failure : reindex(failure, failure.index, index) }
}
