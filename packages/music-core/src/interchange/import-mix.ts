// SPDX-License-Identifier: Apache-2.0
/**
 * The default mix of an imported score (docs/spec/music.md, Interchange › Default import
 * mix): pan, level and reverb send from the parts' instruments and order, by fixed rules.
 * Mix only: notes, instruments and the master are never touched.
 */
import { presetGroup, type InstrumentPreset, type Track } from '../model'

/** One source instrument: a MusicXML part (its staves in order) or a MIDI track. */
export interface MixUnit {
  name: string
  tracks: Track[]
}

/** What the default mix set on one track: information, never a deviation. */
export interface MixNote {
  track: string
  pan: number
  gainDb: number
  reverbSend: number
  /** which rule placed it, in English */
  seat: string
}

type Family = 'violin' | 'viola' | 'cello' | 'bass' | 'voice' | 'keyboard' | 'percussion' | 'other'

export const IMPORT_REVERB_SEND = 0.3

const KEYBOARDS = new Set<InstrumentPreset>([
  'piano',
  'epiano',
  'organ',
  'harpsichord',
  'celesta',
  'accordion',
  'bandoneon',
  'harp',
])
const NAMED: [Family, RegExp][] = [
  ['cello', /\b(violoncell[eoi]?|cello|vc|vcl|vlc)\b/],
  [
    'bass',
    /\b(contrabass[oi]?|contrabbass[oi]|double ?bass|kontrabass|contrebasse|string bass|cb)\b/,
  ],
  ['viola', /\b(viola|vla|vle|bratsche)\b/],
  ['violin', /\b(violin[eoi]?|violon|vln|vn|vl|geige)\b/],
]
export const VOICE =
  /\b(voice|vocals?|soprano|sopran|mezzo|alto|contralto|tenor|tenore|baritone?|bariton|bass voice|singer|choir|chorus|coro|chor|canto|stimme|voix)\b/

export const plainName = (name: string) =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss')

/** A unit's family: its name first (bowed strings, voices), then its preset. */
function familyOf(unit: MixUnit): Family {
  const preset = unit.tracks[0]!.instrument.preset
  const group = presetGroup(preset)
  if (group === 'percussion') return 'percussion'
  const name = plainName(unit.name)
  for (const [family, pattern] of NAMED) if (pattern.test(name)) return family
  if (preset === 'violin' || preset === 'fiddle' || preset === 'stringSection') return 'violin'
  if (preset === 'viola') return 'viola'
  if (preset === 'cello') return 'cello'
  if (preset === 'doubleBass') return 'bass'
  if (preset === 'choir' || preset === 'singer' || preset === 'singerHigh') return 'voice'
  if (VOICE.test(name) && group !== 'winds' && group !== 'plucked' && group !== 'bowed')
    return 'voice'
  if (KEYBOARDS.has(preset)) return 'keyboard'
  return 'other'
}

const round = (x: number) => Math.round(x * 100) / 100 || 0
/** n values evenly from a to b (one: their middle unless given). */
const even = (n: number, a: number, b: number, single = (a + b) / 2) =>
  n === 1 ? [single] : Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1))

const STRING_SEATS: Record<'violin' | 'viola' | 'cello' | 'bass', (n: number) => number[]> = {
  violin: (n) =>
    n === 1 ? [-0.5] : n === 2 ? [-0.5, 0.25] : n === 3 ? [-0.5, 0, 0.5] : even(n, -0.6, 0.3),
  viola: (n) => even(n, 0.45, 0.65, 0.55),
  cello: (n) => even(n, -0.3, -0.1, -0.2),
  bass: (n) => even(n, 0.1, 0.3, 0.2),
}
const STRING_NAMES = { violin: 'violin', viola: 'viola', cello: 'cello', bass: 'double bass' }

/** Sets each track's mix and returns what it set (docs/spec/music.md, Default import mix). */
export function applyImportMix(units: MixUnit[]): MixNote[] {
  const families = units.map(familyOf)
  const melodic = units.flatMap((_, i) => (families[i] === 'percussion' ? [] : [i]))
  const place = new Map<number, { pan: number; spread: number; seat: string }>()
  const keyboards = melodic.filter((i) => families[i] === 'keyboard')
  if (melodic.length === 1) place.set(melodic[0]!, { pan: 0, spread: 0.1, seat: 'solo' })
  else if (melodic.length === 2 && keyboards.length === 1) {
    for (const i of melodic)
      place.set(
        i,
        families[i] === 'keyboard'
          ? { pan: 0, spread: 0.15, seat: 'keyboard with a soloist' }
          : { pan: 0, spread: 0.1, seat: 'soloist' },
      )
  } else {
    for (const family of ['violin', 'viola', 'cello', 'bass'] as const) {
      const seated = melodic.filter((i) => families[i] === family)
      const pans = STRING_SEATS[family](seated.length)
      seated.forEach((i, k) =>
        place.set(i, {
          pan: pans[k]!,
          spread: 0.1,
          seat: `${STRING_NAMES[family]} ${k + 1} of ${seated.length}`,
        }),
      )
    }
    const others = melodic.filter((i) => !place.has(i))
    const pans = even(others.length, -0.4, 0.4)
    others.forEach((i, k) =>
      place.set(i, {
        pan: pans[k]!,
        spread: 0.1,
        seat: `${families[i]} ${k + 1} of ${others.length} across the stage`,
      }),
    )
  }
  const notes: MixNote[] = []
  units.forEach((unit, i) => {
    const order = melodic.indexOf(i)
    const role =
      order < 0
        ? 'percussion'
        : melodic.length < 3
          ? 'full level'
          : order === 0
            ? 'melody'
            : order === melodic.length - 1
              ? 'bass, lowered'
              : 'inner voice, lowered'
    const gainDb = role === 'bass, lowered' ? -1 : role === 'inner voice, lowered' ? -1.5 : 0
    const at = place.get(i) ?? { pan: 0, spread: 0, seat: 'percussion' }
    const pans = even(unit.tracks.length, at.pan + at.spread, at.pan - at.spread, at.pan)
    unit.tracks.forEach((track, s) => {
      track.mix.pan = round(pans[s]!)
      track.mix.gainDb = gainDb
      track.mix.reverbSend = IMPORT_REVERB_SEND
      notes.push({
        track: track.name,
        pan: track.mix.pan,
        gainDb,
        reverbSend: IMPORT_REVERB_SEND,
        seat: `${at.seat}${unit.tracks.length > 1 ? `, staff ${s + 1} of ${unit.tracks.length}` : ''}; ${role}`,
      })
    })
  })
  return notes
}
