// SPDX-License-Identifier: Apache-2.0
/**
 * The audio op catalogue for agents (docs/spec/audio.md, AI): each op's schema (`./op-specs`)
 * with its note, example and group (`./op-notes`), for the agent's tools, the guide, the CLI
 * and MCP. Split from `./ops`, which checks and applies ops, so the editor's first open
 * carries none of the catalogue's text; it is imported from here, not through `./ops`,
 * because a re-export there would put it back in the first open.
 */
import { type JsonSchema, type OpCatalogBody, signatureOf } from '@gladoffice/platform/op-catalog'
import { GROUPS, OP_NOTES } from './op-notes'
import { AUDIO_OP_NAMES, OPS, type OpSpec, schemaOf } from './op-specs'
import { type SoundGuide, soundNote } from './ops-sound'

let cached:
  | { ids: readonly string[]; voices: readonly string[]; sound?: SoundGuide; body: OpCatalogBody }
  | undefined

/**
 * The catalogue: one entry per op with its JSON schema (the agent's tools, the guide).
 * `sfxIds`, the built-in sounds' ids, become insertSound's enum and `voiceIds` tts's: the
 * agent surface and the CLI pass them; this module imports no list. `sound`, the recipes'
 * parameters and the built-ins' lengths, peaks and bands, joins the sound ops' notes
 * (`soundNote`).
 */
export function audioOpCatalogBody(
  sfxIds: readonly string[] = [],
  voiceIds: readonly string[] = [],
  sound?: SoundGuide,
): OpCatalogBody {
  if (cached?.ids === sfxIds && cached.voices === voiceIds && cached.sound === sound)
    return cached.body
  const withEnum = (schema: JsonSchema, field: string, ids: readonly string[]): JsonSchema => {
    const prop = schema.properties?.[field]
    return prop && ids.length
      ? { ...schema, properties: { ...schema.properties, [field]: { ...prop, enum: [...ids] } } }
      : schema
  }
  const withIds = (schema: JsonSchema) =>
    withEnum(withEnum(schema, 'sound', sfxIds), 'voice', voiceIds)
  const body: OpCatalogBody = {
    domain: 'audio',
    groups: GROUPS.map((g) => ({
      ...g,
      ops: AUDIO_OP_NAMES.filter((op) => OPS[op].group === g.name),
    })),
    ops: GROUPS.flatMap((g) =>
      AUDIO_OP_NAMES.filter((op) => OPS[op].group === g.name).map((op) => {
        const spec: OpSpec = OPS[op]
        const { note, example } = OP_NOTES[op]
        // the note in the place it had in the schema before it moved out (the API contract)
        const { type, ...rest } = schemaOf(op)
        const schema = withParams(withIds({ type, description: note, ...rest }), op, sound)
        return {
          op,
          group: g.name,
          signature: signatureOf(schema),
          note: soundNote(op, note, sound),
          schema,
          ...(example ? { examples: [example] } : {}),
          ...(spec.fieldAliases ? { fieldAliases: spec.fieldAliases } : {}),
        }
      }),
    ),
  }
  cached = { ids: sfxIds, voices: voiceIds, sound, body }
  return body
}

/** insertSynth's schema with every recipe parameter, when the host's guide has them */
function withParams(schema: JsonSchema, op: string, sound?: SoundGuide): JsonSchema {
  const params = schema.properties?.params
  if (op !== 'insertSynth' || !params || !sound?.params) return schema
  return {
    ...schema,
    properties: { ...schema.properties, params: { ...params, properties: { ...sound.params } } },
  }
}
