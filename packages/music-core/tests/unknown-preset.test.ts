// SPDX-License-Identifier: Apache-2.0
// An instrument this version does not know (docs/format/README.md, Names from a growing list):
// kept verbatim with its parameters, written back, played as the piano.
import { describe, expect, it } from 'vitest'
import { CATALOG_NAME } from '@gladoffice/platform/catalog-name'
import {
  MusicFileError,
  PRESET_NAMES,
  effectiveParams,
  parseMusicFile,
  playedTrack,
  serializeText,
  defaultParams,
} from '../src'
import { sample } from './helpers'

const withPreset = (preset: string, params: Record<string, number> = {}) => {
  const file = JSON.parse(serializeText(sample()))
  file.tracks[0].instrument = { preset, params }
  return JSON.stringify(file)
}

describe('an unknown instrument preset', () => {
  it('every preset name today is a catalogue name', () => {
    for (const name of PRESET_NAMES) expect(name).toMatch(CATALOG_NAME)
  })

  it('is kept with its parameters and written back', () => {
    const doc = parseMusicFile(withPreset('future-harp', { shimmer: 0.4 }))
    expect(doc.tracks[0]!.instrument).toEqual({ preset: 'future-harp', params: { shimmer: 0.4 } })
    const again = JSON.parse(serializeText(doc))
    expect(again.tracks[0].instrument).toEqual({ preset: 'future-harp', params: { shimmer: 0.4 } })
  })

  it('plays as the piano with its parameters left out', () => {
    const doc = parseMusicFile(withPreset('future-harp', { shimmer: 0.4 }))
    const played = playedTrack(doc.tracks[0]!)
    expect(played.instrument).toEqual({ preset: 'piano', params: {} })
    expect(effectiveParams(doc.tracks[0]!)).toEqual(defaultParams('piano'))
    const known = doc.tracks[1]!
    expect(playedTrack(known)).toBe(known)
  })

  it('a preset that is not a name is still refused', () => {
    expect(() => parseMusicFile(withPreset('<harp>'))).toThrow(MusicFileError)
  })
})
