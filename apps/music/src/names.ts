// SPDX-License-Identifier: Apache-2.0
/**
 * What the editor shows for names the app stores in English (docs/spec/i18n.md,
 * Dictionaries): presets, parameters, roles, keys, and the default track names.
 */
import type {
  InstrumentPreset,
  Issue,
  MusicDoc,
  PresetGroup,
  Track,
  TrackRole,
} from '@gladoffice/music-core'
import type { Params } from '@gladoffice/i18n'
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

/** The same localized check explanation for the issue count and the affected bar. */
export function formatIssue(issue: Issue, doc: MusicDoc, strings: MusicStrings): string {
  const t = (key: MusicKey, params?: Params) => translate(strings, key, params)
  const location: string[] = []
  if (issue.section)
    location.push(
      t('issueLocation', {
        section: doc.sections.find((s) => s.id === issue.section)!.name,
        bar: issue.bar!,
      }),
    )
  if (issue.track)
    location.push(
      trackName(
        doc.tracks.find((track) => track.id === issue.track)!,
        strings,
      ),
    )
  if (issue.note) location.push(t('issueNote', { note: issue.note }))
  if (issue.beat) location.push(t('issueBeat', { beat: issue.beat }))
  let text: string
  switch (issue.code) {
    case 'bar-underfull':
    case 'bar-overfull':
      text = t('issueBarLength', { value: issue.value!, max: issue.max! })
      break
    case 'out-of-range':
      text = t('issuePitchRange', {
        value: issue.value!,
        min: issue.min!,
        max: issue.max!,
        preset: presetLabel(issue.preset!, strings),
      })
      break
    case 'unknown-chord':
      text = t('unknownChord', { symbol: issue.value! })
      break
    case 'unknown-key':
      text = t('issueUnknownKey', { value: issue.value! })
      break
    case 'empty-form':
      text = t('issueEmptyForm')
      break
    case 'param-range': {
      const labels: Record<string, MusicKey> = {
        gainDb: 'gain',
        pan: 'pan',
        reverbSend: 'reverbSend',
        driveDb: 'drive',
        compression: 'compressionAmount',
        decay: 'reverbDecay',
        preDelayMs: 'reverbPreDelay',
        damping: 'reverbDamping',
        wet: 'reverbWet',
      }
      const parameter =
        issue.scope === 'tempo'
          ? t('tempo')
          : issue.scope === 'instrument'
            ? paramLabel(issue.parameter!, strings)
            : t(labels[issue.parameter!]!)
      const scope =
        issue.scope === 'reverb'
          ? `${t('reverb')}: `
          : issue.scope === 'master'
            ? `${t('master')}: `
            : ''
      text = t('issueParameterRange', {
        parameter: scope + parameter,
        value: issue.value!,
        min: issue.min!,
        max: issue.max!,
      })
      break
    }
    default:
      text = issue.message
  }
  return [...location, text].join(': ')
}
