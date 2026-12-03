// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's setDocumentInfo op for a sound (docs/spec/audio.md, AI; docs/spec/
 * document-info.md, CLI and MCP): the project's tags, the common metadata and a sound's own
 * `album` and `date`, with the checks of every domain's setDocumentInfo. `./ops` merges it into
 * the catalogue; it commits with the rest of its batch as one undo step, so the editor, the
 * in-app agent, the live tab and the CLI set it the same way.
 */
import {
  METADATA_FIELDS,
  METADATA_JSON_SCHEMA,
  readMetadata,
} from '@gladoffice/gladformat/metadata'
import { unknownFieldMessage, type JsonSchema } from '@gladoffice/platform/op-catalog'
import type { AudioDoc } from './model'
import { LIMITS } from './project-fields'
import { cleanProjectMeta, type ProjectMeta } from './project-meta'

export const META_OP = 'setDocumentInfo'

/** a sound's own fields beside the common metadata */
const OWN = {
  album: 'the album or collection the sound belongs to',
  date: 'the recording date as written, such as 2026-12-02',
} as const

const fields: Record<string, JsonSchema> = {
  ...Object.fromEntries(
    Object.entries(METADATA_JSON_SCHEMA.properties).map(([field, schema]) => {
      const { minLength: _, ...rest } = schema as JsonSchema & { minLength?: number }
      return [
        field,
        {
          ...rest,
          description:
            ('description' in schema ? `${schema.description}; ` : '') +
            (schema.type === 'array' ? '[] removes it' : '"" removes it'),
        } as JsonSchema,
      ]
    }),
  ),
  ...Object.fromEntries(
    Object.entries(OWN).map(([field, words]) => [
      field,
      { type: 'string', maxLength: LIMITS.text, description: `${words}; "" removes it` },
    ]),
  ),
}

export const META_OPS = {
  [META_OP]: {
    group: 'info',
    note: 'Set the project\'s tags (its Info): the common metadata of every GladOffice format plus album and date, written into the tags of a saved or rendered file. The fields given are set, "" or [] removes one, the others stay; authors are {name, role?} with role author (default), composer, lyricist, arranger, artist, editor, translator or illustrator; license is an SPDX expression (licenseText for other terms or a URL); language is a list of BCP 47 tags, the primary first. audio_read gives them as meta.',
    fields,
    example:
      '{"op":"setDocumentInfo","title":"Interview","authors":[{"name":"Ana","role":"artist"}]}',
  },
}

const NAMES = [...METADATA_FIELDS, ...Object.keys(OWN)]

const removes = (v: unknown) => v === '' || (Array.isArray(v) && !v.length)

/**
 * What is wrong with a setDocumentInfo op's fields, or undefined: the checks of every domain's
 * setDocumentInfo (the shared reader's, `""` and `[]` removing a field) and the length of a
 * sound's own fields. The op parser calls it in place of the schema check, which refuses an
 * empty string.
 */
export function metaOpFault(op: Record<string, unknown>): string | undefined {
  const unknown = Object.keys(op).find((key) => key !== 'op' && !NAMES.includes(key))
  if (unknown) return unknownFieldMessage(unknown, NAMES)
  const given = NAMES.filter((field) => op[field] !== undefined)
  if (!given.length) return `give at least one of ${NAMES.join(', ')}`
  const bad: string[] = []
  for (const field of Object.keys(OWN)) {
    const v = op[field]
    if (v !== undefined && (typeof v !== 'string' || [...v].length > LIMITS.text)) bad.push(field)
  }
  const values = Object.fromEntries(
    METADATA_FIELDS.filter((f) => op[f] !== undefined && !removes(op[f])).map((f) => [f, op[f]]),
  )
  readMetadata(values, (path) => bad.push(path))
  return bad.length
    ? `${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} not valid (strings, lists of strings; authors [{name, role?}]; license an SPDX expression; language a list of BCP 47 tags; album and date at most ${LIMITS.text} characters)`
    : undefined
}

/** One checked setDocumentInfo op on `doc`: its fields over the tags; the summary line. */
export function applyMetaOp(doc: AudioDoc, op: Record<string, unknown>): string {
  const given = NAMES.filter((field) => op[field] !== undefined)
  const patch = Object.fromEntries(given.map((f) => [f, op[f]])) as ProjectMeta
  doc.setMeta(cleanProjectMeta({ ...doc.meta, ...patch }))
  return `set the project's ${given.join(', ')}`
}
