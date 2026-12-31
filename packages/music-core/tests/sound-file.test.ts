// SPDX-License-Identifier: Apache-2.0
// The .gladsound format (docs/format/gladsound.md; docs/spec/sound-effects.md, .gladsound documents).
import { readFileSync } from 'node:fs'
import Ajv2020 from 'ajv/dist/2020'
import { describe, expect, it } from 'vitest'
import { METADATA_JSON_SCHEMA } from '@gladoffice/gladformat/metadata'
import { newerFormatOf } from '@gladoffice/platform/newer-format'
import {
  readSoundFile,
  renderSoundFile,
  soundFileWav,
  soundFrom,
  writeSoundFile,
  type SoundLayer,
} from '../src/sfx/gladsound'
import { gladsoundSchema } from '../src/sfx/sound-schema'
import { SYNTH_RECIPES, SYNTH_SPECS } from '../src/sfx/synth-spec'
import { wavInfo } from '../src/wav'

const RATE = 16_000
const page = readFileSync(new URL('../../../docs/format/gladsound.md', import.meta.url), 'utf8')
const examples = [...page.matchAll(/```json\n([\s\S]*?)```/g)].map((m) => m[1]!)

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const text = (b: Uint8Array) => new TextDecoder().decode(b)
const layer = (over: Partial<SoundLayer> = {}): SoundLayer => ({
  recipe: 'tone',
  params: { freq: 400, decay: 0.02 },
  ...over,
})
const file = (over: object = {}) => ({ format: 'gladsound', schema: 1, layers: [layer()], ...over })
const render = (over: object = {}) => renderSoundFile(soundFrom(file(over)).sound, RATE)
/** the loudest sample's size from `from` to `to` seconds */
const peak = (x: Float32Array, from: number, to: number) =>
  x.subarray(from * RATE, to * RATE).reduce((most, v) => Math.max(most, Math.abs(v)), 0)

const valid = new Ajv2020({ strict: false }).compile(
  gladsoundSchema('https://gladoffice.com/schema/gladsound.json', METADATA_JSON_SCHEMA),
)

describe('the .gladsound format', () => {
  it("the format page's examples read and are the writer's own layout", () => {
    expect(examples).toHaveLength(2)
    for (const example of examples) {
      const { sound, unknown } = readSoundFile(new TextEncoder().encode(example))
      expect(unknown).toEqual([])
      expect(text(writeSoundFile(sound))).toBe(example)
      expect(valid(JSON.parse(example)), JSON.stringify(valid.errors)).toBe(true)
    }
    for (const recipe of SYNTH_RECIPES) {
      const row = page.split('\n').find((line) => line.startsWith(`| \`${recipe}\``))!
      for (const name of Object.keys(SYNTH_SPECS[recipe].params))
        expect(row).toContain(`\`${name}\``)
    }
  })

  it('a sound file reads, writes its own layout and keeps what it does not know', () => {
    const { sound, unknown } = readSoundFile(
      bytes({
        later: { a: [1] },
        layers: [{ pan: 1, ...layer({ params: { freq: 400, warmth: 2 } }) }],
        meta: { title: 'T', mood: 'x' },
        minor: 4,
        schema: 1,
        format: 'gladsound',
        extensions: { 'com.example': 1 },
      }),
    )
    expect(unknown.sort()).toEqual(['later', 'layers[0].pan', 'layers[0].params.warmth'])
    const out = text(writeSoundFile(sound))
    expect(JSON.parse(out)).toEqual(sound)
    expect(Object.keys(JSON.parse(out))).toEqual([
      ...['format', 'schema', 'minor', 'meta', 'layers', 'extensions', 'later'],
    ])
    expect(text(writeSoundFile(readSoundFile(new TextEncoder().encode(out)).sound))).toBe(out)
    // what it does not know changes no sample
    expect(renderSoundFile(sound, RATE)).toEqual(
      render({ layers: [layer({ params: { freq: 400 } })] }),
    )
  })

  it('a long layer opens up, and its numbers stay as they are', () => {
    const partials = Array.from({ length: 12 }, (_, i) => [i + 1.23456789, 0.5, 0.1])
    const sound = {
      format: 'gladsound',
      schema: 1,
      layers: [layer({ recipe: 'pluck', params: { partials } })],
    }
    const out = text(writeSoundFile(readSoundFile(bytes(sound)).sound))
    expect(JSON.parse(out)).toEqual(sound)
    expect(out).toContain('\n          [1.23456789, 0.5, 0.1],\n')
  })

  it('a bad value refuses the file with its path', () => {
    const bad: [object, string][] = [
      [{ format: 'gladmusic' }, 'format: '],
      [{ layers: [] }, 'layers: '],
      [{ layers: Array(33).fill(layer()) }, 'layers: '],
      [{ seconds: 31 }, 'seconds: '],
      [{ seed: 1.5 }, 'seed: '],
      [{ loop: 1 }, 'loop: '],
      [{ meta: { license: '((' } }, 'meta.license: '],
      [{ layers: [layer({ at: -1 })] }, 'layers[0].at: '],
      [{ layers: [layer(), layer({ gainDb: 13 })] }, 'layers[1].gainDb: '],
      [{ layers: [layer({ params: { decay: 31 } })] }, 'layers[0].params.decay: '],
      [{ layers: [layer({ recipe: '' })] }, 'layers[0].recipe: '],
      [{ layers: [{ ...layer(), repeat: { count: 2 } }] }, 'layers[0].repeat.every: '],
      [
        { layers: [layer({ params: { length: 20 }, repeat: { count: 16, every: 1 } })] },
        'layers: more than 300 s',
      ],
    ]
    for (const [over, message] of bad) {
      const value = file(over)
      expect(() => readSoundFile(bytes(value)), message).toThrow(message)
    }
    expect(() => readSoundFile(new TextEncoder().encode('{'))).toThrow('not JSON')
    expect(() => readSoundFile(bytes([]))).toThrow('an object with layers')
  })

  it('the schema takes what the reader takes', () => {
    const reads = (value: unknown) => {
      try {
        readSoundFile(bytes(value))
        return true
      } catch {
        return false
      }
    }
    const values = [
      file({ seconds: 31 }),
      file({ meta: { title: 'T' }, loop: true, seconds: 1, seed: 3 }),
      file({ layers: [layer({ recipe: 'later' })] }),
      file({ layers: [layer({ params: { freq: 'A4', curve: 'smooth', other: 1 } })] }),
      file({ layers: [layer({ params: { curve: 'bent' } })] }),
      file({ layers: [layer({ recipe: 'pluck', params: { partials: [[1, 1, 0.2]] } })] }),
      file({ layers: [layer({ recipe: 'pluck', params: { partials: [[1, 2, 0.2]] } })] }),
      file({ layers: [layer({ repeat: { count: 0, every: 1 } })] }),
      { layers: [layer()] },
    ]
    expect(values.map(reads)).toEqual([false, true, true, true, false, true, false, false, false])
    expect(values.map((v) => valid(v))).toEqual(values.map(reads))
  })

  it('a newer major is refused as a newer file', () => {
    let error: unknown
    try {
      readSoundFile(bytes(file({ schema: 2 })))
    } catch (e) {
      error = e
    }
    expect(newerFormatOf(error)).toEqual({ format: 'gladsound', fileSchema: 2, appSchema: 1 })
  })
})

describe('a .gladsound rendered', () => {
  const noise = { recipe: 'noise', params: { decay: 0.02, length: 0.1 } }

  it('the same file gives the same samples', () => {
    const over = { seed: 5, layers: [layer(), noise] }
    expect(render(over)).toEqual(render(over))
    expect(render({ ...over, seed: 6 })).not.toEqual(render(over))
    expect(peak(render(over), 0, 1)).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6)
    expect(wavInfo(soundFileWav(bytes(file())))).toEqual({})
  })

  it("a changed layer leaves the others' samples as they were", () => {
    const after = { ...noise, at: 0.2 }
    const [a, b] = [300, 900].map((freq) =>
      render({
        seconds: 0.4,
        layers: [layer({ params: { freq, decay: 0.01, length: 0.1 } }), after],
      }),
    )
    // the finishing scales the whole sound, so the noise is the same up to one factor
    const at = Math.round(0.21 * RATE)
    const factor = a![at]! / b![at]!
    for (let i = at; i < at + 500; i++) expect(a![i]! / factor).toBeCloseTo(b![i]!, 3)
  })

  it('a repeat spaces, varies and fades its hits by its seed', () => {
    const repeat = { count: 3, every: 0.2, stepDb: -6 }
    const x = render({ seconds: 0.6, layers: [layer({ repeat })] })
    const hits = [0, 0.2, 0.4].map((from) => peak(x, from, from + 0.15))
    expect(hits[1]! / hits[0]!).toBeCloseTo(0.5, 1)
    expect(hits[2]! / hits[1]!).toBeCloseTo(0.5, 1)
    expect(peak(x, 0.17, 0.199)).toBeLessThan(hits[2]! / 20)
    const varied = { ...repeat, jitter: 1, varyDb: 6, varyCents: 200 }
    const one = render({ seconds: 0.6, seed: 1, layers: [layer({ repeat: varied })] })
    expect(one).toEqual(render({ seconds: 0.6, seed: 1, layers: [layer({ repeat: varied })] }))
    expect(one).not.toEqual(render({ seconds: 0.6, seed: 2, layers: [layer({ repeat: varied })] }))
  })

  it('a loop runs on from its end into its start', () => {
    const over = { seconds: 0.3, layers: [layer({ at: 0.25, params: { freq: 400, decay: 0.05 } })] }
    // the hit's tail passes the end: cut in a one-shot, at the start of a loop
    expect(peak(render(over), 0, 0.1)).toBeLessThan(0.01)
    const loop = render({ ...over, loop: true })
    expect(loop).toHaveLength(0.3 * RATE)
    expect(peak(loop, 0, 0.1)).toBeGreaterThan(0.1)
    expect(Math.abs(loop[0]! - loop.at(-1)!)).toBeLessThan(peak(loop, 0.25, 0.3) / 4)
  })

  it('an unknown recipe keeps its layer, silent', () => {
    const later = layer({ recipe: 'later', at: 5 })
    const { sound, unknown } = soundFrom(file({ layers: [layer(), later] }))
    expect(unknown).toEqual(['layers[1].recipe'])
    expect(sound.layers[1]).toEqual(later)
    expect(renderSoundFile(sound, RATE)).toEqual(render())
    expect(peak(render({ layers: [later] }), 0, 1)).toBe(0)
  })

  it('without seconds it lasts to the end of its last hit', () => {
    expect(render({ layers: [layer({ at: 0.5, params: { length: 0.25 } })] })).toHaveLength(
      0.75 * RATE,
    )
  })
})
