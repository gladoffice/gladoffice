// SPDX-License-Identifier: Apache-2.0
/**
 * What the editor shows for names the app stores in English (docs/spec/i18n.md,
 * Dictionaries): presets, parameters, roles, keys, the default track names and the
 * standard part names of library pieces.
 */
import type {
  Duration,
  InstrumentPreset,
  Issue,
  MusicDoc,
  PresetGroup,
  Track,
  TrackRole,
} from '@gladoffice/music-core'
import type { Params } from '@gladoffice/i18n'
import { en, translate, type MusicKey, type MusicStrings } from './strings'

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
/** A MIDI pitch as a note name, sharps for the black keys: 124 is "E9", 21 is "A0". */
export const noteName = (midi: number): string =>
  `${SHARP_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`

/** The string key that names a written duration: "Dotted quarter note". */
export function durationKey(d: Duration): MusicKey {
  const plain = (
    {
      1: 'durWhole',
      2: 'durHalf',
      4: 'durQuarter',
      8: 'durEighth',
      16: 'dur16th',
      32: 'dur32nd',
      64: 'dur64th',
    } as const
  )[d.base]
  return d.dots === 2
    ? (`${plain}DoubleDotted` as MusicKey)
    : d.dots
      ? (`${plain}Dotted` as MusicKey)
      : plain
}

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

/** A parameter's label; a kept voice's own parameter without one shows its name. */
export const paramLabel = (name: string, strings: MusicStrings) =>
  Object.hasOwn(en, `param_${name}`) ? translate(strings, `param_${name}` as MusicKey) : name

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
/** The standard part names library pieces give their tracks (music.md, Tracks in the panel). */
const PART_NAMES: Record<string, MusicKey> = {
  Violin: 'part_violin',
  Viola: 'part_viola',
  Cello: 'part_cello',
  'Double bass': 'part_doubleBass',
  Flute: 'part_flute',
  Piccolo: 'part_piccolo',
  Oboe: 'part_oboe',
  'English horn': 'part_englishHorn',
  Clarinet: 'part_clarinet',
  'Bass clarinet': 'part_bassClarinet',
  'Basset horn': 'part_bassetHorn',
  Bassoon: 'part_bassoon',
  Contrabassoon: 'part_contrabassoon',
  Horn: 'part_horn',
  Trumpet: 'part_trumpet',
  Trombone: 'part_trombone',
  'Alto trombone': 'part_altoTrombone',
  'Tenor trombone': 'part_tenorTrombone',
  'Bass trombone': 'part_bassTrombone',
  Tuba: 'part_tuba',
  Timpani: 'part_timpani',
  Percussion: 'part_percussion',
  Triangle: 'part_triangle',
  Cymbals: 'part_cymbals',
  'Bass drum': 'part_bassDrum',
  'Snare drum': 'part_snareDrum',
  Tambourine: 'part_tambourine',
  Castanets: 'part_castanets',
  'Tom-toms': 'part_tomToms',
  Xylophone: 'part_xylophone',
  Glockenspiel: 'part_glockenspiel',
  Celesta: 'part_celesta',
  Harp: 'part_harp',
  Piano: 'part_piano',
  Harpsichord: 'part_harpsichord',
  Organ: 'part_organ',
  Guitar: 'part_guitar',
  Continuo: 'part_continuo',
  'Solo violin': 'part_soloViolin',
  'Solo cello': 'part_soloCello',
  Voice: 'part_voice',
  Soprano: 'part_soprano',
  Alto: 'part_alto',
  Tenor: 'part_tenor',
  'Soprano and alto': 'part_sopranoAlto',
  'Tenor and bass': 'part_tenorBass',
  Chords: 'part_chords',
  Primo: 'part_primo',
  Secondo: 'part_secondo',
  'Right hand': 'part_rightHand',
  'Left hand': 'part_leftHand',
  Pedal: 'part_pedal',
}
/**
 * The instrument names library tracks are renamed to after re-orchestration (music-library.md,
 * Track names after re-orchestration): each is its preset's English label, shown as that label.
 */
const INSTRUMENT_NAMES: Record<string, MusicKey> = Object.fromEntries(
  (
    [
      'epiano',
      'musicBox',
      'vibraphone',
      'marimba',
      'steelpan',
      'accordion',
      'bandoneon',
      'banjo',
      'mandolin',
      'ukulele',
      'oud',
      'kora',
      'charango',
      'sitar',
      'koto',
      'guzheng',
      'pipa',
      'stringSection',
      'erhu',
      'fiddle',
      'dizi',
      'shakuhachi',
      'quena',
      'ney',
      'saxophone',
      'harmonica',
      'brassSection',
      'bagpipe',
      'sawLead',
      'supersaw',
      'choir',
      'singer',
      'singerHigh',
      'clap',
      'shaker',
      'toms',
      'crash',
      'ride',
      'cowbell',
      'woodblock',
      'congas',
      'bongos',
      'djembe',
      'cajon',
      'tabla',
      'taiko',
      'gong',
    ] as const
  ).map((preset) => [en[`preset_${preset}`], `preset_${preset}` as MusicKey]),
)
/** A part's staff: "Harp right hand", "Primo left hand", "Organ pedal". */
const STAVES: Record<string, MusicKey> = {
  'right hand': 'part_ofRightHand',
  'left hand': 'part_ofLeftHand',
  pedal: 'part_ofPedal',
}
const NUMBERED = /^(.+?)((?: (?:[IVX]+|\d+))(?:, (?:[IVX]+|\d+))*)$/

/** A listed name, translated, with its part numbers ("Violin II", "Right hand 2"); else undefined. */
function partName(name: string, track: Track, strings: MusicStrings): string | undefined {
  // "Bass" is the bass line of a new score, or a bass voice on a choir
  if (name === 'Bass')
    return translate(
      strings,
      ['choir', 'singer', 'singerHigh'].includes(track.instrument.preset)
        ? 'part_bassVoice'
        : 'track_bass',
    )
  const key = DEFAULT_NAMES[name] ?? PART_NAMES[name] ?? INSTRUMENT_NAMES[name]
  if (key) return translate(strings, key)
  const numbered = NUMBERED.exec(name)
  if (numbered) {
    const base = partName(numbered[1]!, track, strings)
    return base && base + numbered[2]
  }
  const staff = /^(.+) (right hand|left hand|pedal)$/.exec(name)
  if (staff) {
    const part = partName(staff[1]!, track, strings)
    return part && translate(strings, STAVES[staff[2]!]!, { part })
  }
  return undefined
}

/** What the editor shows for a track: listed names translated, any other name as stored. */
export function trackName(track: Track, strings: MusicStrings): string {
  return partName(track.name, track, strings) ?? track.name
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
  const track = issue.track && doc.tracks.find((track) => track.id === issue.track)
  const part = track ? trackName(track, strings) : ''
  if (part) location.push(part)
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
        value: noteName(Number(issue.value)),
        min: noteName(issue.min!),
        max: noteName(issue.max!),
        preset: issue.preset ? presetLabel(issue.preset, strings) : part,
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
    case 'unknown-preset':
      text = t('issueUnknownPreset', {
        preset: issue.preset!,
        fallback: presetLabel(issue.value as InstrumentPreset, strings),
      })
      break
    case 'tab-unplayable':
      text = t('issueTab', { note: noteName(Number(issue.value)) })
      break
    case 'voice-unplayable': {
      const fallback = presetLabel(issue.preset!, strings)
      text =
        issue.value === 'sampler'
          ? t('issueVoiceSampled', { fallback })
          : t('issueVoiceUnplayable', { fallback })
      break
    }
    case 'unused-param':
      text = t('issueUnusedParam', {
        parameter: issue.parameter!,
        preset: presetLabel(issue.preset!, strings),
      })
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
