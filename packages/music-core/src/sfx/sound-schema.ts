// SPDX-License-Identifier: Apache-2.0
/**
 * The JSON Schema of a `.gladsound` (docs/format/gladsound.md), made from the tables of
 * `sound-fields.ts` and `synth-spec.ts`. It names what this version knows; a field beside
 * those is allowed, as the reader keeps it. What it cannot say (the seconds of sound to make in
 * all) the reader checks.
 */
import {
  GLADSOUND_SCHEMA,
  LAYER_FIELDS,
  REPEAT_FIELDS,
  SOUND_FIELDS,
  SOUND_LIMITS as LIMITS,
} from './sound-fields'
import {
  SYNTH_CURVES,
  SYNTH_FILTERS,
  SYNTH_RECIPES,
  SYNTH_SPECS,
  type SynthParam,
} from './synth-spec'

const range = ([minimum, maximum]: readonly [number, number], type = 'number') => ({
  type,
  minimum,
  maximum,
})
const list = (items: object) => ({ type: 'array', minItems: 1, maxItems: 16, items })
const AMP = range([0, 1])
const RATIO = range([0.1, 40])

function paramSchema(p: SynthParam): object {
  switch (p.kind) {
    case 'hz':
      return {
        anyOf: [
          range([p.min!, p.max!]),
          { type: 'string', description: 'a note name ("A4") or a MIDI number ("69")' },
        ],
      }
    case 's':
    case 'num':
      return range([p.min!, p.max!])
    case 'curve':
      return { enum: [...SYNTH_CURVES] }
    case 'filter':
      return { enum: [...SYNTH_FILTERS] }
    case 'amps':
      return list(AMP)
    case 'ratios':
      return list(RATIO)
    case 'partials':
      return list({
        type: 'array',
        prefixItems: [RATIO, AMP, range([0.001, 30])],
        minItems: 3,
        maxItems: 3,
      })
  }
}

const object = (
  fields: readonly string[],
  properties: Record<string, object>,
  required: string[],
) => {
  if (Object.keys(properties).join() !== fields.join()) throw new Error('schema and fields differ')
  return { type: 'object', required, properties }
}

/** the schema; `id` is where it is published, `metadata` the common metadata's (as `gladaudioSchema`) */
export function gladsoundSchema(id: string, metadata: object): Record<string, unknown> {
  const layer = object(
    LAYER_FIELDS,
    {
      recipe: { type: 'string', examples: [...SYNTH_RECIPES] },
      at: range(LIMITS.at),
      gainDb: range(LIMITS.gainDb),
      params: { type: 'object' },
      repeat: object(
        REPEAT_FIELDS,
        {
          count: range(LIMITS.count, 'integer'),
          every: range(LIMITS.every),
          jitter: range(LIMITS.jitter),
          stepDb: range(LIMITS.stepDb),
          varyDb: range(LIMITS.varyDb),
          varyCents: range(LIMITS.varyCents),
        },
        ['count', 'every'],
      ),
    },
    ['recipe'],
  )
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: id,
    title: 'GladOffice sound (.gladsound)',
    ...object(
      SOUND_FIELDS,
      {
        format: { const: 'gladsound' },
        schema: { const: GLADSOUND_SCHEMA },
        minor: { type: 'integer', minimum: 0 },
        meta: metadata,
        seconds: range(LIMITS.seconds),
        loop: { type: 'boolean' },
        seed: range(LIMITS.seed, 'integer'),
        layers: {
          type: 'array',
          minItems: 1,
          maxItems: LIMITS.layers,
          items: {
            ...layer,
            allOf: SYNTH_RECIPES.map((recipe) => ({
              if: { properties: { recipe: { const: recipe } } },
              then: {
                properties: {
                  params: {
                    type: 'object',
                    properties: Object.fromEntries(
                      Object.entries(SYNTH_SPECS[recipe].params).map(([name, p]) => [
                        name,
                        paramSchema(p),
                      ]),
                    ),
                  },
                },
              },
            })),
          },
        },
        extensions: { type: 'object' },
      },
      ['format', 'schema', 'layers'],
    ),
  }
}
