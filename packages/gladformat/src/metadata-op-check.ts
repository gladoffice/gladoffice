// SPDX-License-Identifier: Apache-2.0
// The check of the op that sets a document's Info (docs/spec/document-info.md, Agents), apart
// from its catalog entry (metadata-op.ts), so an editor whose first open checks ops carries no
// catalog text (Audio's, docs/spec/audio.md, Budgets). DOM-free and Node-free.
import { closestField } from '@gladoffice/platform/op-catalog'
import { METADATA_FIELDS, readMetadata, unwritable, type MetadataField } from './metadata'

export const INFO_OP = 'setDocumentInfo'

export interface InfoOpOptions {
  /** the common metadata fields the domain's file can hold (all by default) */
  fields?: readonly MetadataField[]
  /** the string fields a domain's Info has beside the common metadata (Office's subject, category, company) */
  extra?: readonly string[]
  /** the op's name in a domain that names ops its own way (PDF) */
  name?: string
  /** why this domain refuses a field it does not take (another domain's, or one its file cannot hold) */
  elsewhere?: (field: string) => string | undefined
}

/** the older names of Info's fields (docs/format/README.md, Common metadata: no older fields) */
const RENAMED: Record<string, string> = {
  author: 'use authors: [{name, role?}]',
  comments: 'use description',
}

/** the fields the op takes, in order: the common metadata it takes, then `extra` */
export const infoOpFields = (options: InfoOpOptions = {}): string[] => [
  ...(options.fields ?? METADATA_FIELDS),
  ...(options.extra ?? []),
]

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/** Why an Info op is refused, or null. */
export function infoOpError(op: unknown, options: InfoOpOptions = {}): string | null {
  const name = options.name ?? INFO_OP
  if (!isObject(op)) return `${name}: the op must be an object`
  const allowed = infoOpFields(options)
  const unknown = Object.keys(op).filter((key) => key !== 'op' && !allowed.includes(key))
  if (unknown.length) {
    const named = unknown.map((key) => {
      const guess = closestField(key, allowed)
      const why = RENAMED[key] ?? (guess ? `did you mean "${guess}"?` : options.elsewhere?.(key))
      return why ? `"${key}" (${why})` : `"${key}"`
    })
    return `${name}: unknown field${unknown.length > 1 ? 's' : ''} ${named.join(', ')}; fields: ${allowed.join(', ')}`
  }
  const own = (options.extra ?? []).find((field) => field in op && typeof op[field] !== 'string')
  if (own) return `${name}: ${own} must be a string ("" removes it)`
  const unstorable = (options.extra ?? []).find(
    (field) => typeof op[field] === 'string' && unwritable(op[field] as string),
  )
  if (unstorable)
    return `${name}: ${unstorable} holds a character a file cannot store (a control character or half a surrogate pair)`
  const bad: string[] = []
  readMetadata(op, (path) => bad.push(path))
  return bad.length
    ? `${name}: ${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} not valid (strings, lists of strings; authors [{name, role?}]; license an SPDX expression; language a list of BCP 47 tags)`
    : null
}
