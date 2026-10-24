// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  DRUM_PRESETS,
  PRESET_GROUPS,
  PRESET_NAMES,
  PRESETS,
  checkScore,
  defaultParams,
  gladmusicJsonSchema,
  paramSpecs,
  parseMusicFile,
  presetAuthor,
  serializeText,
  type InstrumentPreset,
} from '../src'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { renderVoice } from '../src/synth/instruments'
import { VOICES } from '../src/synth/instruments/index'
import type { Voice } from '../src/synth/instruments/voice'
import { mulberry32 } from '../src/synth/prng'
import { render as renderFamily } from './instruments/family'
import { sample } from './helpers'

// voices fitted to recordings render from their data files
loadDataFromDisk()

/** The sample with its first track playing `preset` with `params`. */
function withPreset(preset: InstrumentPreset, params: Record<string, number>) {
  const doc = sample()
  doc.tracks[0]!.instrument = { preset, params }
  return doc
}

describe('music presets', () => {
  it('every preset is in exactly one menu family', () => {
    const listed = PRESET_GROUPS.flatMap((g) => g.presets)
    expect([...listed].sort()).toEqual([...PRESET_NAMES].sort())
    expect(new Set(listed).size).toBe(listed.length)
  })

  it('every preset declares whether it is monophonic', () => {
    for (const preset of PRESET_NAMES)
      expect(typeof PRESETS[preset].monophonic, preset).toBe('boolean')
    for (const preset of ['violin', 'fiddle', 'shakuhachi', 'flute', 'erhu', 'trumpet'] as const)
      expect(PRESETS[preset].monophonic, preset).toBe(true)
    for (const preset of [
      'stringSection',
      'choir',
      'piano',
      'organ',
      'accordion',
      'harp',
      'guzheng',
      'koto',
    ] as const)
      expect(PRESETS[preset].monophonic, preset).toBe(false)
  })

  it('every family drum voice is a drum preset', () => {
    for (const [name, voice] of Object.entries(VOICES))
      expect(DRUM_PRESETS.includes(name as InstrumentPreset), name).toBe(
        Boolean((voice as { drum?: true }).drum),
      )
  })

  it('every preset parses with its parameters and rejects unknown ones', () => {
    for (const preset of PRESET_NAMES) {
      const text = serializeText(withPreset(preset, defaultParams(preset)))
      expect(parseMusicFile(text).tracks[0]!.instrument.params).toEqual(defaultParams(preset))
      const bad = serializeText(withPreset(preset, { notAParam: 1 }))
      expect(() => parseMusicFile(bad), preset).toThrow(
        `"notAParam" is not a parameter of ${preset}`,
      )
    }
  })

  it('check reports a preset parameter outside its range', () => {
    for (const preset of PRESET_NAMES) {
      const [name, spec] = Object.entries(paramSpecs(preset))[0]!
      const issues = checkScore(withPreset(preset, { [name]: spec.max + 1 }))
      expect(
        issues.some((i) => i.code === 'param-range' && i.message.includes(name)),
        preset,
      ).toBe(true)
    }
  })

  it('every preset has an author', () => {
    for (const preset of PRESET_NAMES) expect(presetAuthor(preset).trim(), preset).not.toBe('')
    expect(presetAuthor('epiano')).toBe('GPT 6.1 Sol xhigh')
  })

  it('the schema file lists every preset', () => {
    const path = fileURLToPath(new URL('../schema/gladmusic-3.json', import.meta.url))
    const text = readFileSync(path, 'utf8')
    for (const preset of PRESET_NAMES) expect(text, preset).toContain(`"${preset}"`)
    expect(JSON.parse(text)).toEqual(gladmusicJsonSchema())
  })
})

describe('music family voices', () => {
  it('a family voice renders through renderVoice as its family tests render it', () => {
    for (const [name, voice] of Object.entries(VOICES) as [InstrumentPreset, Voice][]) {
      const midi = voice.drum ? 60 : Math.round((voice.range[0] + voice.range[1]) / 2)
      const direct = renderFamily(voice, midi, 0.3, 0.8)
      const routed = renderVoice(name, defaultParams(name), [midi], 0.3, 0.8, 44_100, mulberry32(1))
      expect(routed.length, name).toBe(direct.length)
      expect(
        routed.every((v, i) => v === direct[i]),
        name,
      ).toBe(true)
    }
  })
})
