// SPDX-License-Identifier: Apache-2.0
// Old files after a preset or parameter is renamed or removed (docs/spec/music/format-ops.md,
// File format › Renamed and removed instruments): reading is tolerant, the ops stay strict.
import { afterEach, describe, expect, it } from 'vitest'
import {
  MASTER_RANGES,
  MIX_RANGES,
  PARAM_RENAMES,
  PRESET_RENAMES,
  REMOVED_PRESETS,
  REVERB_RANGES,
  arrange,
  checkScore,
  defaultParams,
  effectiveParams,
  newScore,
  paramSpecs,
  parseMusicFile,
  playedScore,
  playedTrack,
  renderScore,
  serializeText,
  type MusicDoc,
} from '../src'
import { rejected } from './helpers'

/** A new score's text with one track's instrument as an older version wrote it. */
const written = (track: string, instrument: { preset: string; params: Record<string, number> }) => {
  const file = JSON.parse(serializeText(newScore()))
  file.tracks.find((t: { id: string }) => t.id === track).instrument = instrument
  return JSON.stringify(file)
}
const trackOf = (doc: ReturnType<typeof parseMusicFile>, id: string) =>
  doc.tracks.find((t) => t.id === id)!
const writtenTrack = (text: string, id: string) =>
  JSON.parse(text).tracks.find((t: { id: string }) => t.id === id)

afterEach(() => {
  for (const table of [PRESET_RENAMES, PARAM_RENAMES, REMOVED_PRESETS])
    for (const key of Object.keys(table)) delete (table as Record<string, unknown>)[key]
})

describe('renamed and removed instruments', () => {
  it('a file with a parameter the preset no longer has opens, drops it and says so', () => {
    const text = written('melody', { preset: 'epiano', params: { wobble: 0.3, tine: 0.5 } })
    const doc = parseMusicFile(text)
    const melody = trackOf(doc, 'melody')
    // kept as written, so a save does not lose it
    expect(melody.instrument.params).toEqual({ wobble: 0.3, tine: 0.5 })
    expect(writtenTrack(serializeText(doc), 'melody').instrument.params).toEqual({
      tine: 0.5,
      wobble: 0.3,
    })
    // dropped from what plays
    expect(effectiveParams(melody)).not.toHaveProperty('wobble')
    expect(effectiveParams(melody)).toEqual({ ...defaultParams('epiano'), tine: 0.5 })
    const issues = checkScore(doc).filter((i) => i.code === 'unused-param')
    expect(issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        track: 'melody',
        preset: 'epiano',
        parameter: 'wobble',
        message: 'parameter “wobble” of preset epiano is no longer used',
      }),
    ])
  })

  it('a file with a renamed preset opens as the new preset', () => {
    PRESET_RENAMES.oldKeys = 'epiano'
    const doc = parseMusicFile(written('melody', { preset: 'oldKeys', params: { tine: 0.5 } }))
    expect(trackOf(doc, 'melody').instrument).toEqual({
      preset: 'epiano',
      params: { tine: 0.5 },
    })
    expect(checkScore(doc).filter((i) => i.track === 'melody')).toEqual([])
    expect(writtenTrack(serializeText(doc), 'melody').instrument.preset).toBe('epiano')
  })

  it('a file with a renamed parameter opens with the new name', () => {
    PRESET_RENAMES.oldKeys = 'epiano'
    PARAM_RENAMES.epiano = { shine: 'tine', bark: 'tine' }
    const doc = parseMusicFile(written('melody', { preset: 'oldKeys', params: { shine: 0.4 } }))
    expect(trackOf(doc, 'melody').instrument.params).toEqual({ tine: 0.4 })
    // the new name already written wins; the old one is kept as written
    const both = parseMusicFile(
      written('melody', { preset: 'epiano', params: { bark: 0.2, tine: 0.6 } }),
    )
    expect(trackOf(both, 'melody').instrument.params).toEqual({ bark: 0.2, tine: 0.6 })
    expect(effectiveParams(trackOf(both, 'melody')).tine).toBe(0.6)
  })

  it('a file with a removed preset opens as the nearest preset, keeps its name and says so', () => {
    REMOVED_PRESETS.toyPiano = 'celesta'
    const text = written('melody', { preset: 'toyPiano', params: { sparkle: 2 } })
    const doc = parseMusicFile(text)
    const melody = trackOf(doc, 'melody')
    expect(melody.instrument).toEqual({ preset: 'toyPiano', params: { sparkle: 2 } })
    expect(playedTrack(melody).instrument).toEqual({ preset: 'celesta', params: {} })
    expect(effectiveParams(playedTrack(melody))).toEqual(defaultParams('celesta'))
    expect(writtenTrack(serializeText(doc), 'melody').instrument).toEqual({
      preset: 'toyPiano',
      params: { sparkle: 2 },
    })
    expect(checkScore(doc).filter((i) => i.code === 'unknown-preset')).toEqual([
      expect.objectContaining({
        severity: 'warning',
        track: 'melody',
        preset: 'toyPiano',
        value: 'celesta',
        message: 'preset “toyPiano” is not known here; the track plays as celesta',
      }),
    ])
    // the unknown preset's own parameters are not reported one by one
    expect(checkScore(doc).some((i) => i.code === 'unused-param')).toBe(false)
  })

  it("an unknown preset falls back by role: the role's preset for an auto track, the piano for notes", () => {
    const fallback = (track: string) =>
      playedTrack(trackOf(parseMusicFile(written(track, { preset: 'gone', params: {} })), track))
        .instrument.preset
    expect(fallback('melody')).toBe('piano')
    expect(fallback('pad')).toBe('pad')
    expect(fallback('arp')).toBe('pluck')
    expect(fallback('bass')).toBe('bass')
    expect(fallback('snare')).toBe('kick')
  })

  it('setTrackInstrument stays strict for new writes', () => {
    const doc = newScore()
    expect(
      rejected(doc, [{ op: 'setTrackInstrument', track: 'melody', preset: 'gone' }]),
    ).toBeTruthy()
    expect(
      rejected(doc, [{ op: 'setTrackInstrument', track: 'melody', params: { wobble: 1 } }]),
    ).toMatchObject({ error: expect.stringContaining('"wobble" is not a parameter of epiano') })
    const unknown = parseMusicFile(written('melody', { preset: 'gone', params: {} }))
    expect(
      rejected(unknown, [{ op: 'setTrackInstrument', track: 'melody', params: { tine: 1 } }]),
    ).toMatchObject({ error: expect.stringContaining('choose a preset first') })
  })

  it('a parameter out of range plays clamped to the range, and the file keeps its value', () => {
    const [name, spec] = Object.entries(paramSpecs('epiano'))[0]!
    for (const value of [spec.max + 5, spec.min - 5]) {
      const text = written('melody', { preset: 'epiano', params: { [name]: value } })
      const doc = parseMusicFile(text)
      const melody = trackOf(doc, 'melody')
      expect(melody.instrument.params[name]).toBe(value)
      expect(writtenTrack(serializeText(doc), 'melody').instrument.params[name]).toBe(value)
      expect(effectiveParams(melody)[name]).toBe(value > spec.max ? spec.max : spec.min)
      expect(checkScore(doc).filter((i) => i.code === 'param-range')).toEqual([
        expect.objectContaining({
          severity: 'warning',
          scope: 'instrument',
          track: 'melody',
          parameter: name,
          value,
        }),
      ])
    }
  })

  /** The score with `edit` applied, read back from its file: what an old file holds. */
  const opened = (edit: (doc: MusicDoc) => void) => {
    const doc = newScore()
    edit(doc)
    return parseMusicFile(serializeText(doc))
  }
  const warned = (doc: MusicDoc, scope: string) =>
    checkScore(doc).filter((i) => i.code === 'param-range' && i.scope === scope)
  const small = { sampleRate: 8000 }

  it('a tempo out of range plays clamped, and the file keeps its value', () => {
    const still = opened((d) => (d.global.bpm = 0))
    expect(still.global.bpm).toBe(0)
    expect(JSON.parse(serializeText(still)).global.bpm).toBe(0)
    expect(arrange(still).secondsPerBeat).toBe(60 / 10)
    expect(warned(still, 'tempo')).toEqual([
      expect.objectContaining({ severity: 'warning', value: 0 }),
    ])
    // the classical library's tempos outside the editor's 20 to 300 play as written
    const written = opened((d) => (d.sections[0]!.bars[1]!.tempo = 400))
    expect(arrange(written).tempo).not.toEqual(
      arrange(opened((d) => (d.sections[0]!.bars[1]!.tempo = 300))).tempo,
    )
    expect(warned(written, 'tempo').map((i) => i.severity)).toEqual(['warning'])
    const fast = opened((d) => {
      d.global.bpm = 5000
      d.sections[0]!.bars[2]!.ramp = { bpm: 1000, bars: 1 }
    })
    const fitted = opened((d) => {
      d.global.bpm = 1000
      d.sections[0]!.bars[2]!.ramp = { bpm: 1000, bars: 1 }
    })
    expect(JSON.parse(serializeText(fast)).global.bpm).toBe(5000)
    expect(arrange(fast).tempo).toEqual(arrange(fitted).tempo)
    expect(renderScore(fast, small)).toEqual(renderScore(fitted, small))
  })

  it('a track mix out of range plays clamped, and the file keeps its value', () => {
    const loud = opened((d) =>
      Object.assign(d.tracks[0]!.mix, { gainDb: 40, pan: -3, reverbSend: 2 }),
    )
    expect(JSON.parse(serializeText(loud)).tracks[0].mix).toMatchObject({
      gainDb: 40,
      pan: -3,
      reverbSend: 2,
    })
    expect(playedScore(loud).tracks[0]!.mix).toMatchObject({
      gainDb: MIX_RANGES.gainDb.max,
      pan: MIX_RANGES.pan.min,
      reverbSend: MIX_RANGES.reverbSend.max,
    })
    expect(loud.tracks[0]!.mix.gainDb).toBe(40)
    expect(warned(loud, 'mix').map((i) => [i.parameter, i.severity])).toEqual([
      ['gainDb', 'warning'],
      ['pan', 'warning'],
      ['reverbSend', 'warning'],
    ])
  })

  it('a reverb setting out of range plays clamped, and the file keeps its value', () => {
    const wet = opened((d) => Object.assign(d.master.reverb, { decay: -1, wet: 9 }))
    expect(JSON.parse(serializeText(wet)).master.reverb).toMatchObject({ decay: -1, wet: 9 })
    expect(playedScore(wet).master.reverb).toMatchObject({
      decay: REVERB_RANGES.decay.min,
      wet: REVERB_RANGES.wet.max,
    })
    expect(warned(wet, 'reverb').map((i) => i.severity)).toEqual(['warning', 'warning'])
  })

  it('a master setting out of range plays clamped, and the file keeps its value', () => {
    const hot = opened((d) =>
      Object.assign(d.master, { gainDb: 100, driveDb: -90, compression: 5 }),
    )
    expect(JSON.parse(serializeText(hot)).master).toMatchObject({
      gainDb: 100,
      driveDb: -90,
      compression: 5,
    })
    const fitted = opened((d) =>
      Object.assign(d.master, {
        gainDb: MASTER_RANGES.gainDb.max,
        driveDb: MASTER_RANGES.driveDb.min,
        compression: MASTER_RANGES.compression.max,
      }),
    )
    expect(playedScore(hot).master).toEqual(fitted.master)
    expect(warned(hot, 'master').map((i) => i.severity)).toEqual(['warning', 'warning', 'warning'])
    expect(renderScore(hot, small)).toEqual(renderScore(fitted, small))
  })

  it('only a value that is not a number is a param-range error', () => {
    const doc = newScore()
    doc.master.gainDb = Number.NaN
    expect(checkScore(doc).filter((i) => i.code === 'param-range')).toEqual([
      expect.objectContaining({ severity: 'error', scope: 'master', parameter: 'gainDb' }),
    ])
  })
})
