// SPDX-License-Identifier: Apache-2.0
/**
 * The catalogue's setDocumentInfo op for a sound (docs/spec/audio.md, AI; docs/spec/
 * document-info.md, CLI and MCP): the project's tags, the common metadata and a sound's own
 * `album` and `date`, with the checks of every domain's setDocumentInfo. `./ops` merges it into
 * the catalogue; it commits with the rest of its batch as one undo step, so the editor, the
 * in-app agent, the live tab and the CLI set it the same way.
 */
import { METADATA_FIELDS, METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import { infoOpError } from '@gladoffice/gladformat/metadata-op'
import { OpError, type JsonSchema } from '@gladoffice/platform/op-catalog'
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
const INFO_OPTIONS = { extra: Object.keys(OWN) }

/**
 * What is wrong with a setDocumentInfo op's fields, or undefined: every domain's check
 * (`infoOpError`, `""` and `[]` removing a field, a sound's own fields as its extra strings),
 * at least one field, and the length of a sound's own fields as the project reader counts it.
 * The op parser calls it in place of the schema check, which refuses an empty string.
 */
export function metaOpFault(op: Record<string, unknown>): string | undefined {
  const error = infoOpError(op, INFO_OPTIONS)
  if (error) return error
  if (!NAMES.some((field) => op[field] !== undefined))
    return `give at least one of ${NAMES.join(', ')}`
  // in UTF-16 units, as the common metadata's limits and the tag reader's cut count
  const long = Object.keys(OWN).find((f) => ((op[f] as string) ?? '').length > LIMITS.text)
  return long
    ? `${META_OP}: ${long} is longer than ${LIMITS.text} UTF-16 units (a character outside the BMP counts two)`
    : undefined
}

/** One checked setDocumentInfo op on `doc`: its fields over the tags; the summary line. */
export function applyMetaOp(doc: AudioDoc, op: Record<string, unknown>): string {
  if (doc.tagsUnreadable)
    throw new OpError(
      `${META_OP}: this sound file's own tags could not be read with certainty (${doc.tagsUnreadable}), so its Info is not edited: an edit would write over them. Export it as WAV or FLAC, or save it as a .gladaudio project, to start new Info`,
      'op_rejected',
    )
  const given = NAMES.filter((field) => op[field] !== undefined)
  const patch = Object.fromEntries(given.map((f) => [f, op[f]])) as ProjectMeta
  doc.setMeta(cleanProjectMeta({ ...doc.meta, ...patch }))
  return `set the project's ${given.join(', ')}`
}
