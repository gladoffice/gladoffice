// SPDX-License-Identifier: Apache-2.0
/**
 * What the editor shows for names the app stores in English (docs/spec/i18n.md,
 * Dictionaries): presets, parameters, roles, keys, and the default track names.
 */
import type { InstrumentPreset, PresetGroup, Track, TrackRole } from '@gladoffice/music-core'
import { translate, type MusicKey, type MusicStrings } from './strings'

/** Major keys around the circle of fifths, then minor keys. */
const TONICS_MAJOR = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F']
const TONICS_MINOR = ['A', 'E', 'B', 'F#', 'C#', 'G#', 'Eb', 'Bb', 'F', 'C', 'G', 'D']
export const KEYS = [
  ...TONICS_MAJOR.map((t) => `${t} major`),
  ...TONICS_MINOR.map((t) => `${t} minor`),
]
export const TIME_SIGNATURES = ['2/4', '3/4', '4/4', '5/4', '6/8', '9/8', '12/8']

export function keyLabel(key: string, strings: MusicStrings): string {
  const [tonic, mode] = key.split(' ')
  return translate(strings, mode === 'minor' ? 'keyMinor' : 'keyMajor', { tonic: tonic ?? key })
}

export const presetLabel = (preset: InstrumentPreset, strings: MusicStrings) =>
  translate(strings, `preset_${preset}` as MusicKey)

export const groupLabel = (group: PresetGroup, strings: MusicStrings) =>
  translate(strings, `group_${group}` as MusicKey)

export const paramLabel = (name: string, strings: MusicStrings) =>
  translate(strings, `param_${name}` as MusicKey)

export const roleLabel = (role: TrackRole, strings: MusicStrings) =>
  translate(strings, `role_${role}` as MusicKey)

/** The names new scores give their tracks; a name someone typed stays as it is. */
const DEFAULT_NAMES: Record<string, MusicKey> = {
  Melody: 'track_melody',
  'Low melody': 'track_low',
  Pad: 'track_pad',
  Arpeggio: 'track_arp',
  Bass: 'track_bass',
  Kick: 'track_kick',
  Snare: 'track_snare',
  Hat: 'track_hat',
}
export function trackName(track: Track, strings: MusicStrings): string {
  const key = DEFAULT_NAMES[track.name]
  return key ? translate(strings, key) : track.name
}
