// SPDX-License-Identifier: Apache-2.0
// docs/format/gladaudio.md is read by the real reader, so its examples cannot drift from the
// code; the JSON Schema published for project.json agrees with the reader's tables.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { parseProjectJson } from '../src/project-json'
import { METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import { gladaudioSchema as schemaOf } from '../src/project-schema'
import { PROJECT_FIELDS } from '../src/project-fields'

const gladaudioSchema = (id: string) => schemaOf(id, METADATA_JSON_SCHEMA)

const page = readFileSync(new URL('../../../docs/format/gladaudio.md', import.meta.url), 'utf8')
const examples = [...page.matchAll(/```json\n([\s\S]*?)```/g)]
  .map((m) => m[1]!)
  .filter((text) => text.includes('"format": "gladaudio"'))

describe('the gladaudio page', () => {
  it('every example on the gladaudio page reads with the real reader', () => {
    expect(examples.length).toBeGreaterThanOrEqual(2)
    for (const text of examples) expect(() => parseProjectJson(text)).not.toThrow()
  })

  it('the JSON Schema accepts what the reader reads and names every field of the tables', () => {
    const schema = gladaudioSchema('https://gladoffice.com/schema/gladaudio.json')
    expect(Object.keys(schema.properties as object)).toEqual([...PROJECT_FIELDS])
    const validate = new Ajv2020({ strict: true }).compile(schema)
    for (const text of examples)
      expect(validate(JSON.parse(text)), JSON.stringify(validate.errors)).toBe(true)
    expect(validate({ ...JSON.parse(examples[0]!), loop: true })).toBe(false)
    // meta: the common metadata, album and date, nothing else
    const meta = (m: object) => validate({ ...JSON.parse(examples[0]!), meta: m })
    expect(meta({ authors: [{ name: 'A', role: 'composer' }], album: 'B', date: 'c' })).toBe(true)
    expect(meta({ composer: 'A' })).toBe(false)
    expect(meta({ artist: 'A' })).toBe(false)
    expect(meta({ authors: [{ name: 'A', mail: 'a' }] })).toBe(false)
  })

  it('the JSON Schema refuses a playing clip without in and a silent clip with one, as the reader does', () => {
    const validate = new Ajv2020({ strict: true }).compile(
      gladaudioSchema('https://gladoffice.com/schema/gladaudio.json'),
    )
    const example = JSON.parse(examples.find((e) => e.includes('"src"'))!) as {
      tracks: { clips: Record<string, unknown>[] }[]
    }
    const clips = example.tracks.flatMap((t) => t.clips)
    const playing = clips.find((c) => c.src !== undefined)!
    const { in: _in, ...noIn } = playing
    const { src: _src, ...silentWithIn } = playing
    for (const clip of [noIn, silentWithIn]) {
      const project = structuredClone(example)
      project.tracks[0]!.clips = [clip]
      expect(validate(project)).toBe(false)
      expect(() => parseProjectJson(JSON.stringify(project))).toThrow()
    }
  })
})
