// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  PRESET_GROUP_NAMES,
  PRESET_NAMES,
  checkScore,
  newScore,
  paramSpecs,
  type Track,
} from '@gladoffice/music-core'
import { formatIssue, paramLabel, trackName } from '../src/names'
import { en } from '../src/strings'
import { INSTRUMENT_NAMES } from '@gladoffice/music-library/instrument-names'

describe('music names', () => {
  it('every preset, preset family and parameter has an English label', () => {
    const keys = new Set(Object.keys(en))
    for (const group of PRESET_GROUP_NAMES) expect(keys.has(`group_${group}`), group).toBe(true)
    for (const preset of PRESET_NAMES) {
      expect(keys.has(`preset_${preset}`), preset).toBe(true)
      for (const param of Object.keys(paramSpecs(preset)))
        expect(keys.has(`param_${param}`), `${preset}.${param}`).toBe(true)
    }
  })
})

describe('music kept voice parameters', () => {
  it("a kept voice's own parameter without a label shows its name", () => {
    expect(paramLabel('airMix', en)).toBe('airMix')
    expect(paramLabel(Object.keys(paramSpecs('piano'))[0]!, en)).not.toBe('')
  })
})

describe('music issue list', () => {
  it('the issue list explains an unknown preset and an unused parameter', () => {
    const doc = newScore()
    doc.tracks[0]!.instrument = { preset: 'epiano', params: { wobble: 1 } }
    doc.tracks[1]!.instrument = { preset: 'gone' as Track['instrument']['preset'], params: {} }
    const texts = checkScore(doc)
      .filter((i) => i.code === 'unused-param' || i.code === 'unknown-preset')
      .map((i) => formatIssue(i, doc, en))
    expect(texts).toEqual([
      `${trackName(doc.tracks[0]!, en)}: The setting “wobble” of ${en.preset_epiano} is no longer used.`,
      `${trackName(doc.tracks[1]!, en)}: This version has no instrument “gone”; the track plays as ${en.preset_pad}.`,
    ])
  })

  it('the issue list names the part whose own range a note leaves, not the sound it borrows', () => {
    const doc = newScore()
    doc.tracks[0]!.name = 'Bassoon 2'
    doc.tracks[0]!.instrument = { preset: 'clarinet', params: {} }
    doc.sections[0]!.bars[0]!.notes = { [doc.tracks[0]!.id]: [{ pitch: 90, dur: { base: 1 } }] }
    const [text] = checkScore(doc)
      .filter((i) => i.code === 'out-of-range')
      .map((i) => formatIssue(i, doc, en))
    expect(text).toContain('Pitch F#6 is outside Bassoon 2’s range A#1–F5.')
  })

  it('the issue list explains a voice it cannot play', () => {
    const doc = newScore()
    const keep = (track: Track, type: string, engine = 1) =>
      (track.instrument = {
        ...track.instrument,
        engine,
        voice: { params: {}, nodes: [{ id: 'out', type }] },
      })
    keep(doc.tracks[0]!, 'sampler')
    keep(doc.tracks[1]!, 'granular')
    keep(doc.tracks[2]!, 'model:piano', 2)
    const texts = checkScore(doc)
      .filter((i) => i.code === 'voice-unplayable')
      .map((i) => formatIssue(i, doc, en))
    expect(texts).toEqual([
      `${trackName(doc.tracks[0]!, en)}: This file uses sampled instruments, which this version cannot play yet; the track plays as ${en.preset_epiano}.`,
      `${trackName(doc.tracks[1]!, en)}: The sound kept for this track needs a newer GladOffice; the track plays as ${en.preset_pad}.`,
      `${trackName(doc.tracks[2]!, en)}: The sound kept for this track needs a newer GladOffice; the track plays as ${en.preset_pluck}.`,
    ])
  })
})

describe('music track names', () => {
  const strings = {
    ...en,
    track_melody: 'MELODY',
    track_bass: 'BASS LINE',
    part_violin: 'VIOLON',
    part_bassVoice: 'BASSE',
    part_rightHand: 'MAIN DROITE',
    part_harp: 'HARPE',
    part_ofRightHand: '{part}, main droite',
  }
  const named = (name: string, preset = 'piano') =>
    trackName(
      { ...newScore().tracks[0]!, name, instrument: { preset, params: {} } } as Track,
      strings,
    )

  it('music names translate default and standard part names with their numbers and keep typed names', () => {
    expect(named('Melody')).toBe('MELODY')
    expect(named('Violin')).toBe('VIOLON')
    expect(named('Violin II')).toBe('VIOLON II')
    expect(named('Violin 1, 2')).toBe('VIOLON 1, 2')
    expect(named('Right hand 2')).toBe('MAIN DROITE 2')
    expect(named('Harp right hand')).toBe('HARPE, main droite')
    // "Bass" is a bass line, or a bass voice on a choir
    expect(named('Bass', 'bass')).toBe('BASS LINE')
    expect(named('Bass I', 'choir')).toBe('BASSE I')
    // anything else stays as typed
    for (const typed of [
      'My violin',
      'violin',
      'Violin in A',
      'Cello and bass',
      'Königin der Nacht',
    ])
      expect(named(typed)).toBe(typed)
    // every listed name has an English label
    for (const key of Object.keys(en).filter((k) => k.startsWith('part_')))
      expect(en[key as keyof typeof en].length).toBeGreaterThan(0)
  })

  it('music names translate the instrument names of renamed library tracks', () => {
    const upper = Object.fromEntries(
      Object.entries(en).map(([key, value]) => [key, `«${value}»`]),
    ) as typeof en
    const shown = (name: string, preset = 'piano') =>
      trackName(
        { ...newScore().tracks[0]!, name, instrument: { preset, params: {} } } as Track,
        upper,
      )
    expect(shown('Cajón', 'cajon')).toBe('«Cajón»')
    expect(shown('Choir 2', 'choir')).toBe('«Choir» 2')
    expect(shown('Electric piano')).toBe('«Electric piano»')
    expect(shown('Hat', 'shaker')).toBe(`«${en.track_hat}»`)
    // every name the library renames a track to shows translated
    for (const name of INSTRUMENT_NAMES) {
      const text = shown(name)
      expect(Object.values(upper), name).toContain(text)
    }
  })
})

it("a reason's closing full stop is dropped in every script", async () => {
  const { dropFinalStop } = await import('../src/strings')
  expect(dropFinalStop('it is not a GladOffice music file.')).toBe(
    'it is not a GladOffice music file',
  )
  // CJK, Devanagari and Urdu full stops, the full-width and half-width forms
  expect(dropFinalStop('它不是GladOffice音乐文件。')).toBe('它不是GladOffice音乐文件')
  expect(dropFinalStop('音楽ファイルではありません。 ')).toBe('音楽ファイルではありません')
  expect(dropFinalStop('यह संगीत फ़ाइल नहीं है।')).toBe('यह संगीत फ़ाइल नहीं है')
  expect(dropFinalStop('یہ فائل نہیں ہے۔')).toBe('یہ فائل نہیں ہے')
  expect(dropFinalStop('不是音乐文件．')).toBe('不是音乐文件')
  expect(dropFinalStop('不是音乐文件｡')).toBe('不是音乐文件')
  // only one stop, and only at the end: an ellipsis and inner stops stay
  expect(dropFinalStop('Wait…')).toBe('Wait…')
  expect(dropFinalStop('a.b; choose a file')).toBe('a.b; choose a file')
  expect(dropFinalStop('ไม่ใช่ไฟล์เพลง')).toBe('ไม่ใช่ไฟล์เพลง')
})
