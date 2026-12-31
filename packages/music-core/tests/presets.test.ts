// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  DRUM_PRESETS,
  PRESET_GROUPS,
  PRESET_NAMES,
  PRESETS,
  checkScore,
  defaultParams,
  paramSpecs,
  parseMusicFile,
  presetAuthor,
  serializeText,
  type InstrumentPreset,
} from '../src'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { renderVoice } from '../src/synth/voice-render'
import { VOICES } from '../src/synth/instruments/index'
import { KEYS } from '../src/synth/instruments/keys'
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

  it('every preset parses with its parameters and keeps an unknown one, which check reports', () => {
    for (const preset of PRESET_NAMES) {
      const text = serializeText(withPreset(preset, defaultParams(preset)))
      expect(parseMusicFile(text).tracks[0]!.instrument.params).toEqual(defaultParams(preset))
      const old = parseMusicFile(serializeText(withPreset(preset, { notAParam: 1 })))
      expect(old.tracks[0]!.instrument.params, preset).toEqual({ notAParam: 1 })
      expect(
        checkScore(old).find((i) => i.code === 'unused-param'),
        preset,
      ).toMatchObject({ parameter: 'notAParam', preset })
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

  it('no preset renders a non-finite sample at 22,050 or 44,100 Hz', () => {
    // the ends of each range, for time; every semitone of the measured keys, whose noise
    // bands reach above the lower rate's Nyquist frequency and fail on scattered notes
    const bad: string[] = []
    for (const sr of [22_050, 44_100])
      for (const name of PRESET_NAMES) {
        const [low, high] = PRESETS[name].range ?? [60, 60]
        const step = name in KEYS && sr === 22_050 ? 1 : Math.max(1, high - low)
        for (let midi = low; midi <= high; midi += step) {
          const x = renderVoice(name, defaultParams(name), [midi], 0.05, 1, sr, mulberry32(1))
          if (!x.every(Number.isFinite)) bad.push(`${name} ${midi} at ${sr} Hz`)
        }
      }
    expect(bad).toEqual([])
  }, 60_000)
})
