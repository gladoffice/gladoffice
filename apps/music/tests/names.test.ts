// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  PRESET_GROUP_NAMES,
  PRESET_NAMES,
  newScore,
  paramSpecs,
  type Track,
} from '@gladoffice/music-core'
import { trackName } from '../src/names'
import { en } from '../src/strings'
import { INSTRUMENT_NAMES } from '../../../packages/music-library/scripts/instrument-names'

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
