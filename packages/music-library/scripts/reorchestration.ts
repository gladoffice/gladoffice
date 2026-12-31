// SPDX-License-Identifier: Apache-2.0
/** Deterministic style/role orchestration. No file access or audio rendering. */
import {
  arrange,
  DRUM_PRESETS,
  PRESETS,
  presetGroup,
  secondsFor,
  type AutoPattern,
  type InstrumentPreset,
  type MusicDoc,
  type Track,
} from '@gladoffice/music-core'
import { isDeepStrictEqual } from 'node:util'

type Preset = InstrumentPreset
type Role = 'melody' | 'harmony' | 'bass' | 'drums'
interface Palette {
  pluck: Preset[]
  lead: Preset[]
  organ: Preset[]
  bell: Preset[]
  bass: Preset[]
  pad: Preset[]
  kit: [Preset, Preset, Preset]
}
const acoustic: Palette = {
  pluck: ['nylonGuitar', 'steelGuitar', 'harp'],
  lead: ['flute', 'violin', 'clarinet'],
  organ: ['piano', 'accordion'],
  bell: ['marimba', 'vibraphone', 'glockenspiel'],
  bass: ['fingerBass'],
  pad: ['stringSection', 'cello', 'choir'],
  kit: ['kickDrum', 'snareDrum', 'hiHat'],
}
const palettes: Record<string, Palette> = {}
function styles(ids: string, values: Partial<Palette>) {
  for (const id of ids.split(' ')) palettes[id] = { ...acoustic, ...values }
}
styles('ambient meditation music-box suspense cinematic documentary inspirational game-dungeon', {
  pluck: ['harp', 'nylonGuitar'],
  organ: ['choir', 'stringSection', 'piano'],
  lead: ['flute', 'cello', 'violin'],
  bass: ['doubleBass', 'cello'],
  kit: ['timpani', 'toms', 'shaker'],
})
styles(
  'warm-acoustic pastoral game-cozy game-puzzle game-jingles corporate holiday presentation-underscore game-town',
  {
    pluck: ['nylonGuitar', 'steelGuitar', 'harp', 'mandolin', 'ukulele'],
    organ: ['accordion', 'piano'],
    bass: ['fingerBass', 'doubleBass'],
    kit: ['cajon', 'snareDrum', 'shaker'],
  },
)
styles('solo-keys baroque', {
  pluck: ['harp', 'harpsichord'],
  lead: ['violin', 'flute', 'clarinet'],
  organ: ['harpsichord', 'piano'],
  bass: ['doubleBass', 'cello'],
  bell: ['celesta', 'harpsichord'],
  pad: ['stringSection', 'cello'],
  kit: ['timpani', 'toms', 'triangle'],
})
styles(
  'lofi neo-soul jazz-lounge bossa-nova chillout japanese-city-pop funk gospel-organ reggae blues swing-big-band',
  {
    pluck: ['cleanGuitar', 'nylonGuitar', 'steelGuitar'],
    lead: ['saxophone', 'trumpet', 'clarinet', 'harmonica'],
    organ: ['piano', 'accordion'],
    bell: ['vibraphone', 'marimba'],
    bass: ['fingerBass', 'slapBass'],
    pad: ['stringSection', 'choir'],
  },
)
palettes['jazz-lounge']!.bass = ['doubleBass']
palettes['swing-big-band']!.bass = ['doubleBass']
palettes['bossa-nova']!.bass = ['doubleBass', 'fingerBass']
styles(
  'light-electronic house synthwave chiptune k-pop tropical-house hip-hop reggaeton dancehall game-menu game-battle game-adventure game-space game-racing',
  {
    pluck: ['cleanGuitar', 'steelGuitar', 'nylonGuitar'],
    lead: ['sawLead', 'supersaw', 'brassSection', 'saxophone'],
    organ: ['piano', 'choir'],
    bass: ['fingerBass', 'sub808'],
    pad: ['stringSection', 'choir'],
    kit: ['kick', 'snare', 'hat'],
  },
)
styles('cantopop c-pop j-pop-anime upbeat-pop game-romance', {
  pluck: ['steelGuitar', 'nylonGuitar', 'cleanGuitar'],
  lead: ['violin', 'flute', 'saxophone'],
  organ: ['piano', 'stringSection'],
  bass: ['fingerBass'],
})
styles('chinese-jiangnan chinese-festive', {
  pluck: ['guzheng', 'pipa'],
  lead: ['dizi', 'erhu'],
  organ: ['guzheng', 'pipa'],
  bell: ['marimba', 'glockenspiel'],
  bass: ['doubleBass', 'cello'],
  pad: ['stringSection', 'cello'],
  kit: ['cajon', 'woodblock', 'shaker'],
})
palettes['chinese-festive']!.kit = ['gong', 'woodblock', 'crash']
styles('east-asian', {
  pluck: ['guzheng', 'pipa', 'koto'],
  lead: ['dizi', 'erhu', 'shakuhachi'],
  organ: ['erhu', 'piano'],
  bass: ['doubleBass', 'cello'],
  pad: ['stringSection', 'choir'],
  kit: ['taiko', 'woodblock', 'shaker'],
})
styles('japanese-traditional okinawan', {
  pluck: ['koto'],
  lead: ['shakuhachi', 'koto'],
  organ: ['koto'],
  bell: ['koto'],
  bass: ['doubleBass', 'cello'],
  kit: ['taiko', 'woodblock', 'shaker'],
  pad: ['stringSection', 'cello'],
})
styles('korean-traditional', {
  pluck: ['harp', 'harp', 'nylonGuitar'],
  lead: ['flute', 'clarinet'],
  organ: ['cello', 'stringSection'],
  bass: ['doubleBass', 'cello'],
  kit: ['taiko', 'woodblock', 'shaker'],
})
styles('mongolian-steppe', {
  pluck: ['nylonGuitar', 'harp'],
  lead: ['cello', 'viola'],
  organ: ['choir', 'cello'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'choir'],
  kit: ['taiko', 'toms', 'shaker'],
})
styles('bhangra bollywood indian-classical', {
  pluck: ['sitar', 'sitar', 'nylonGuitar'],
  lead: ['flute', 'violin'],
  organ: ['accordion', 'piano'],
  bell: ['marimba', 'vibraphone'],
  bass: ['fingerBass', 'doubleBass'],
  kit: ['tabla', 'tabla', 'shaker'],
})
styles('indian-classical', {
  pluck: ['sitar'],
  lead: ['sitar', 'flute'],
  organ: ['sitar', 'stringSection'],
  bell: ['sitar'],
  bass: ['sitar', 'fingerBass'],
  pad: ['stringSection', 'sitar'],
  kit: ['tabla', 'tabla', 'shaker'],
})
styles('gamelan thai-southeast-asian vietnamese', {
  pluck: ['harp', 'nylonGuitar'],
  lead: ['flute', 'clarinet'],
  organ: ['vibraphone', 'marimba'],
  bell: ['vibraphone', 'marimba', 'glockenspiel'],
  bass: ['doubleBass', 'fingerBass'],
  kit: ['gong', 'woodblock', 'shaker'],
})
styles('arabic persian turkish', {
  pluck: ['oud', 'oud', 'harp'],
  lead: ['ney', 'ney', 'violin'],
  organ: ['accordion', 'viola'],
  bass: ['doubleBass'],
  kit: ['congas', 'bongos', 'tambourine'],
  pad: ['stringSection', 'cello'],
})
styles('celtic irish-folk', {
  pluck: ['harp', 'mandolin', 'steelGuitar'],
  lead: ['fiddle', 'flute', 'bagpipe'],
  organ: ['accordion', 'bagpipe'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'cello'],
  kit: ['cajon', 'tambourine', 'shaker'],
})
styles('balkan greek klezmer slavic-folk nordic-folk', {
  pluck: ['mandolin', 'steelGuitar', 'nylonGuitar'],
  lead: ['clarinet', 'fiddle', 'violin'],
  organ: ['accordion'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'cello'],
  kit: ['toms', 'tambourine', 'shaker'],
})
styles('greek', {
  pluck: ['mandolin', 'nylonGuitar'],
  lead: ['mandolin', 'clarinet', 'violin'],
  organ: ['mandolin', 'nylonGuitar'],
  bell: ['mandolin'],
  bass: ['doubleBass'],
  kit: ['toms', 'tambourine', 'shaker'],
})
styles('flamenco fado', {
  pluck: ['nylonGuitar', 'steelGuitar'],
  lead: ['violin', 'clarinet', 'nylonGuitar'],
  organ: ['accordion', 'piano'],
  bass: ['doubleBass'],
  kit: ['cajon', 'clap', 'shaker'],
})
styles('french-musette italian-tarantella polka-waltz german-oompah', {
  pluck: ['nylonGuitar', 'mandolin'],
  lead: ['accordion', 'clarinet', 'trumpet'],
  organ: ['accordion'],
  bass: ['doubleBass', 'tuba'],
  kit: ['kickDrum', 'snareDrum', 'tambourine'],
})
styles('afrobeat highlife ethiopian south-african', {
  pluck: ['cleanGuitar', 'nylonGuitar'],
  lead: ['saxophone', 'trumpet', 'flute'],
  organ: ['piano', 'accordion'],
  bell: ['marimba', 'vibraphone'],
  bass: ['fingerBass', 'slapBass'],
  kit: ['congas', 'djembe', 'shaker'],
})
palettes.ethiopian!.organ = ['piano']
styles('desert-blues kora-west-africa', {
  pluck: ['kora', 'kora', 'steelGuitar'],
  lead: ['cleanGuitar', 'flute'],
  organ: ['kora', 'piano'],
  bell: ['marimba'],
  bass: ['fingerBass', 'doubleBass'],
  kit: ['djembe', 'congas', 'shaker'],
})
styles('mbira', {
  pluck: ['marimba', 'harp'],
  lead: ['marimba', 'flute'],
  organ: ['marimba', 'piano'],
  bell: ['marimba'],
  bass: ['fingerBass'],
  kit: ['congas', 'djembe', 'shaker'],
})
styles('andean', {
  pluck: ['charango', 'nylonGuitar'],
  lead: ['quena', 'quena', 'flute'],
  organ: ['accordion', 'piano'],
  bass: ['doubleBass'],
  kit: ['toms', 'bongos', 'shaker'],
})
styles('tango', {
  pluck: ['nylonGuitar'],
  lead: ['bandoneon', 'violin'],
  organ: ['bandoneon'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'viola', 'cello'],
})
styles('samba bossa-nova cuban-salsa caribbean cumbia', {
  pluck: ['nylonGuitar', 'cleanGuitar'],
  lead: ['trumpet', 'saxophone', 'flute'],
  organ: ['piano', 'accordion'],
  bell: ['marimba', 'vibraphone'],
  bass: ['fingerBass', 'doubleBass'],
  kit: ['congas', 'bongos', 'shaker'],
})
palettes.caribbean!.bell = ['steelpan']
styles('mariachi', {
  pluck: ['nylonGuitar', 'steelGuitar'],
  lead: ['trumpet', 'violin'],
  organ: ['nylonGuitar', 'steelGuitar'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'nylonGuitar', 'steelGuitar'],
  kit: ['toms', 'snareDrum', 'tambourine'],
})
styles('game-adventure', {
  pluck: ['harp', 'nylonGuitar', 'steelGuitar'],
  lead: ['flute', 'violin', 'trumpet'],
  organ: ['piano', 'stringSection'],
  bass: ['doubleBass', 'fingerBass'],
  pad: ['stringSection', 'choir'],
  kit: ['timpani', 'woodblock', 'shaker'],
})
styles('cajun-zydeco country-bluegrass', {
  pluck: ['banjo', 'mandolin', 'steelGuitar'],
  lead: ['fiddle', 'harmonica'],
  organ: ['accordion'],
  bass: ['doubleBass', 'fingerBass'],
  kit: ['kickDrum', 'snareDrum', 'shaker'],
})
styles('hawaiian', {
  pluck: ['ukulele', 'steelGuitar', 'nylonGuitar'],
  lead: ['steelGuitar', 'ukulele'],
  organ: ['piano', 'accordion'],
  bass: ['fingerBass'],
  kit: ['congas', 'bongos', 'shaker'],
})
// the styles added after the import (Adding jobs)
styles('rock-indie', {
  pluck: ['cleanGuitar', 'distortionGuitar', 'steelGuitar'],
  lead: ['distortionGuitar', 'cleanGuitar'],
  organ: ['piano'],
  bell: ['glockenspiel', 'vibraphone'],
  bass: ['fingerBass'],
  pad: ['stringSection', 'choir'],
  kit: ['kickDrum', 'snareDrum', 'hiHat'],
})
styles('kids', {
  pluck: ['ukulele', 'nylonGuitar', 'harp'],
  lead: ['flute', 'clarinet', 'violin'],
  organ: ['piano'],
  bell: ['glockenspiel', 'xylophone', 'marimba'],
  bass: ['doubleBass', 'fingerBass'],
  pad: ['stringSection', 'choir'],
  kit: ['kickDrum', 'clap', 'shaker'],
})

// the styles of the pieces of 2026-12-31 (Adding jobs)
styles('techno trance drum-and-bass trap-beat electro-swing', {
  pluck: ['cleanGuitar', 'harp'],
  lead: ['sawLead', 'supersaw', 'saxophone'],
  organ: ['piano', 'choir'],
  bass: ['sub808', 'fmBass'],
  pad: ['stringSection', 'choir'],
  kit: ['kick', 'snare', 'hat'],
})
styles('indie-rock punk-pop soft-rock surf-rock sports-anthem', {
  pluck: ['cleanGuitar', 'distortionGuitar'],
  lead: ['distortionGuitar', 'cleanGuitar', 'trumpet'],
  organ: ['organ', 'piano'],
  bass: ['fingerBass'],
  pad: ['stringSection', 'choir'],
})
styles('disco contemporary-rnb ska quiz-show news-bed podcast-intro logo-ident', {
  pluck: ['cleanGuitar', 'steelGuitar'],
  lead: ['saxophone', 'trumpet', 'clarinet'],
  organ: ['organ', 'piano'],
  bass: ['fingerBass', 'slapBass'],
  pad: ['stringSection', 'brassSection'],
})
styles('boogie-woogie ragtime', {
  pluck: ['banjo', 'cleanGuitar'],
  lead: ['clarinet', 'trumpet', 'saxophone'],
  organ: ['piano'],
  bell: ['xylophone', 'vibraphone'],
  bass: ['doubleBass', 'tuba'],
})
styles('birthday-party classroom-calm sea-shanty', {
  pluck: ['ukulele', 'steelGuitar', 'mandolin'],
  lead: ['clarinet', 'fiddle', 'flute'],
  organ: ['accordion', 'piano'],
  bell: ['glockenspiel', 'marimba'],
  bass: ['fingerBass', 'doubleBass'],
  kit: ['kickDrum', 'clap', 'tambourine'],
})
styles('lullaby wedding remembrance ramadan-evening waltz-orchestra', {
  pluck: ['harp', 'nylonGuitar'],
  lead: ['cello', 'violin', 'clarinet'],
  organ: ['piano', 'stringSection'],
  bell: ['celesta', 'vibraphone'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'choir'],
  kit: ['timpani', 'triangle', 'shaker'],
})
palettes['ramadan-evening']!.pluck = ['oud', 'harp']
styles('graduation-march spooky-halloween medieval-renaissance', {
  pluck: ['harp', 'nylonGuitar'],
  lead: ['flute', 'clarinet', 'violin'],
  organ: ['stringSection', 'organ'],
  bell: ['celesta', 'xylophone'],
  bass: ['doubleBass', 'cello'],
  pad: ['stringSection', 'choir'],
  kit: ['timpani', 'snareDrum', 'tambourine'],
})
palettes['graduation-march']!.lead = ['brassSection', 'frenchHorn', 'flute']
palettes['medieval-renaissance']!.kit = ['djembe', 'tambourine', 'triangle']

const regional: Partial<Record<Preset, string[]>> = {
  taiko: [
    'japanese-traditional',
    'okinawan',
    'east-asian',
    'korean-traditional',
    'mongolian-steppe',
  ],
  accordion:
    'warm-acoustic pastoral game-cozy game-puzzle game-jingles holiday game-town celtic irish-folk balkan klezmer slavic-folk nordic-folk french-musette italian-tarantella polka-waltz german-oompah cajun-zydeco country-bluegrass tango fado birthday-party kids medieval-renaissance sea-shanty'.split(
      ' ',
    ),
  guzheng: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  pipa: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  erhu: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  dizi: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  koto: ['japanese-traditional', 'okinawan', 'east-asian'],
  shakuhachi: ['japanese-traditional', 'okinawan', 'east-asian'],
  oud: ['arabic', 'persian', 'turkish', 'ramadan-evening'],
  ney: ['arabic', 'persian', 'turkish'],
  sitar: ['bhangra', 'bollywood', 'indian-classical'],
  kora: ['kora-west-africa', 'desert-blues'],
  bandoneon: ['tango'],
  quena: ['andean'],
  charango: ['andean'],
  bagpipe: ['celtic', 'irish-folk'],
}
export const regionalAllowed = (preset: Preset, style: string): boolean =>
  !regional[preset] || regional[preset]!.includes(style)

function hash(text: string): number {
  let value = 2166136261
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return value >>> 0
}
const electronic = new Set(
  'ambient chillout light-electronic house synthwave chiptune k-pop tropical-house dancehall game-battle game-menu game-puzzle game-jingles'.split(
    ' ',
  ),
)
const electricKeys = new Set(
  'lofi neo-soul jazz-lounge japanese-city-pop funk bossa-nova chillout reggae gospel-organ hip-hop blues'.split(
    ' ',
  ),
)
const organs = new Set('gospel-organ reggae funk baroque jazz-lounge neo-soul blues'.split(' '))
const bells = new Set(
  'music-box meditation holiday ambient suspense cinematic game-puzzle game-jingles'.split(' '),
)
const synthLeads = new Set(
  'chiptune synthwave light-electronic game-battle game-menu game-puzzle game-jingles'.split(' '),
)

/** Held events only: release tails do not turn a single line into written polyphony. */
export function playabilityFailure(
  doc: MusicDoc,
  id: string,
  preset: Preset,
  arranged = arrange(doc),
): string | undefined {
  const part = arranged.tracks.find((t) => t.track.id === id)!
  const events = part.events
    .filter((e) => e.vel > 0 && e.pitches.length)
    .sort((a, b) => a.start - b.start)
  if (PRESETS[preset].monophonic) {
    if (part.track.kind === 'auto' && part.track.role === 'pad') return 'polyphonic auto pad'
    let end = -Infinity
    for (const event of events) {
      if (event.pitches.length > 1 || event.start < end - 1e-8) return 'polyphonic held notes'
      end = Math.max(end, event.start + event.dur)
    }
  }
  const family = presetGroup(preset)
  if (family !== 'winds' && family !== 'bowed') return
  for (const [i, event] of events.entries()) {
    const held = secondsFor(arranged, event.start, event.dur)
    if (held + 1e-8 < secondsFor(arranged, event.start, 1 / 8))
      return 'shorter than a 32nd note at the local tempo'
    if (family === 'winds' && held > 12 + 1e-8) return 'wind hold exceeds 12 seconds'
    const previous = events[i - 1]
    if (
      previous &&
      event.start - previous.start < 1 - 1e-8 &&
      Math.abs(event.pitches[0]! - previous.pitches[0]!) > 12
    )
      return 'rapid leap greater than an octave'
  }
}

/** Written pitches plus actual auto/notation pitches through the complete form. */
export function trackPitches(doc: MusicDoc, id: string, arranged = arrange(doc)): number[] {
  return [
    ...doc.sections.flatMap((s) =>
      s.bars.flatMap((b) =>
        (b.notes[id] ?? []).flatMap((n) => (n.pitch === null ? [] : [n.pitch, ...(n.chord ?? [])])),
      ),
    ),
    ...(arranged.tracks.find((t) => t.track.id === id)?.events.flatMap((e) => e.pitches) ?? []),
  ]
}

/** Smallest octave displacement; zero whenever the original register fits. */
export function fitOctave(pitches: number[], preset: Preset): number | null {
  const [low, high] = PRESETS[preset].range
  for (const shift of [
    0, -12, 12, -24, 24, -36, 36, -48, 48, -60, 60, -72, 72, -84, 84, -96, 96, -108, 108, -120, 120,
  ])
    if (pitches.every((p) => p + shift >= low && p + shift <= high)) return shift
  return null
}

export function leadTrack(doc: MusicDoc): string {
  const pitched = doc.tracks.filter(
    (t) =>
      t.kind === 'notes' &&
      !DRUM_PRESETS.includes(t.instrument.preset) &&
      t.instrument.preset !== 'bass' &&
      !/bass|left hand/i.test(t.name),
  )
  const named = pitched.find(
    (t) =>
      /^(lead|melody|main|rh)$/.test(t.id) ||
      /main melody|right hand|lead melody|cantabile/i.test(t.name),
  )
  if (named) return named.id
  const averages = pitched.map((t) => {
    const pitches = doc.sections.flatMap((s) =>
      s.bars.flatMap((b) =>
        (b.notes[t.id] ?? []).flatMap((n) => (n.pitch === null ? [] : [n.pitch])),
      ),
    )
    return { id: t.id, mean: pitches.reduce((a, b) => a + b, 0) / (pitches.length || 1) }
  })
  return averages.sort((a, b) => b.mean - a.mean)[0]?.id ?? doc.tracks[0]!.id
}

function roleOf(track: Track, lead: string): Role {
  if (track.role === 'drums' || DRUM_PRESETS.includes(track.instrument.preset)) return 'drums'
  if (
    track.role === 'bass' ||
    track.instrument.preset === 'bass' ||
    /bass|left hand/i.test(track.name)
  )
    return 'bass'
  if (track.id === lead) return 'melody'
  if (track.kind === 'auto' || /chord|comping|voice \d|pad|cushion|backing/i.test(track.name))
    return 'harmony'
  return 'melody'
}

export interface TrackChange {
  track: string
  from: Preset
  to: Preset
  role: Role
  /** semitones, always a whole octave; zero means the notes were untouched */
  octave: number
}
export interface Orchestration {
  doc: MusicDoc
  changes: TrackChange[]
  lead: string
  protected: boolean
  keptReason?: string
}

function shiftPattern(pattern: AutoPattern | null | undefined, shift: number) {
  if (!pattern || pattern.role === 'drums') return
  pattern.low += shift
  if (pattern.role === 'arp') pattern.rootLow += shift
}

function transposeTrack(doc: MusicDoc, track: Track, shift: number) {
  if (!shift) return
  shiftPattern(track.pattern, shift)
  for (const section of doc.sections) {
    shiftPattern(section.patterns?.[track.id], shift)
    for (const bar of section.bars) {
      shiftPattern(bar.patterns?.[track.id], shift)
      for (const note of bar.notes[track.id] ?? []) {
        if (note.pitch !== null) note.pitch += shift
        if (note.chord) note.chord = note.chord.map((p) => p + shift)
        if (Array.isArray(note.tie)) note.tie = note.tie.map((p) => p + shift)
      }
    }
  }
}

/** Compare the entire score after undoing the explicitly allowed edits. */
export function assertPreserved(before: MusicDoc, after: MusicDoc, changes: TrackChange[]): void {
  const restored = structuredClone(after)
  for (const change of changes) {
    const track = restored.tracks.find((t) => t.id === change.track)!
    if (change.octave && fitOctave(trackPitches(before, change.track), change.to) === 0)
      throw new Error(`${change.track}: unnecessary octave shift`)
    transposeTrack(restored, track, -change.octave)
  }
  restored.tracks.forEach((t, i) => {
    t.instrument = structuredClone(before.tracks[i]!.instrument)
    t.mix.gainDb = before.tracks[i]!.mix.gainDb
  })
  if (!isDeepStrictEqual(restored, before))
    throw new Error('Score changed beyond presets, track gain and recorded octaves')
}

/** Reuse a previously validated mix only for the exact same score and instruments. */
export function canReuseMix(mapped: MusicDoc, baseline: MusicDoc): boolean {
  const reset = structuredClone(baseline)
  reset.tracks.forEach((track, i) => {
    track.mix.gainDb = mapped.tracks[i]!.mix.gainDb
  })
  return isDeepStrictEqual(mapped, reset)
}

function choices(
  preset: Preset,
  role: Role,
  style: string,
  id: string,
  palette: Palette,
): Preset[] {
  const keep = hash(`${id}:${preset}`) % 100
  if (role === 'drums') return [palette.kit[preset === 'kick' ? 0 : preset === 'snare' ? 1 : 2]]
  if (style === 'mariachi' && role === 'melody' && preset !== 'pluck') return palette.lead
  if (role === 'melody' && ['japanese-traditional', 'okinawan', 'indian-classical'].includes(style))
    return palette.lead
  if (preset === 'epiano') return electricKeys.has(style) ? ['epiano'] : ['piano']
  if (preset === 'pluck' && electronic.has(style) && keep < 55) return ['pluck']
  if (preset === 'bass' && electronic.has(style)) return ['bass']
  if (preset === 'organ' && organs.has(style)) return ['organ']
  if (preset === 'bell' && bells.has(style)) return ['bell']
  if (preset === 'squareLead' && synthLeads.has(style) && keep < 95) return ['squareLead']
  if (
    (preset === 'pad' || preset === 'stringPad') &&
    (electronic.has(style) || ['cinematic', 'suspense', 'meditation', 'music-box'].includes(style))
  )
    return [preset]
  if (role === 'bass')
    return ['hip-hop', 'reggaeton', 'dancehall'].includes(style) ? ['sub808'] : palette.bass
  if (preset === 'pluck') return palette.pluck
  if (preset === 'squareLead') return palette.lead
  if (preset === 'organ') return palette.organ
  if (preset === 'bell') return palette.bell
  return palette.pad
}

export function reorchestrate(input: MusicDoc, id: string, style: string): Orchestration {
  const doc = structuredClone(input)
  const lead = leadTrack(doc)
  if (doc.meta.source || ['classical', 'public-domain'].includes(style))
    return {
      doc,
      changes: [],
      lead,
      protected: true,
      keptReason: 'Source-tagged or public-domain score: preserve original instrumentation.',
    }
  const palette = palettes[style]
  if (!palette) throw new Error(`No orchestration palette for style ${style}`)
  const arranged = arrange(input)
  const changes: TrackChange[] = []
  const standIns = new Set(
    'pluck bass epiano organ squareLead bell pad stringPad kick snare hat'.split(' '),
  )
  for (const track of doc.tracks) {
    const from = track.instrument.preset
    if (!standIns.has(from)) {
      const failure = playabilityFailure(input, track.id, from, arranged)
      if (failure) throw new Error(`${id}/${track.id}/${from}: ${failure}`)
      continue
    }
    const role = roleOf(track, lead)
    const pitches = trackPitches(input, track.id, arranged)
    const candidates = choices(from, role, style, id, palette)
    const seed = hash(`${id}:${role}:${track.id}`)
    const start = (style === 'mariachi' ? seed >>> 8 : seed) % candidates.length
    const rotated = candidates.map((_, i) => candidates[(start + i) % candidates.length]!)
    // A track explicitly named after an available instrument takes that voice in its own culture.
    const named = (Object.keys(PRESETS) as Preset[])
      .flatMap((p) => {
        if (
          standIns.has(p) ||
          !regionalAllowed(p, style) ||
          DRUM_PRESETS.includes(p) !== (role === 'drums') ||
          (role === 'melody' &&
            ['japanese-traditional', 'okinawan', 'indian-classical'].includes(style) &&
            !palette.lead.includes(p))
        )
          return []
        const match = new RegExp(`\\b${p.replace(/([A-Z])/g, ' $1').toLowerCase()}\\b`, 'i').exec(
          track.name,
        )
        return match ? [{ preset: p, at: match.index }] : []
      })
      .sort((a, b) => a.at - b.at)[0]?.preset
    const preferred =
      named && candidates[0] !== from && style !== 'mariachi' && role !== 'drums'
        ? named
        : undefined
    const eligible = preferred ? [preferred, ...rotated] : rotated
    const fits = (p: Preset) =>
      regionalAllowed(p, style) && !playabilityFailure(input, track.id, p, arranged)
    const playable = eligible.filter((p) => fits(p) && fitOctave(pitches, p) !== null)
    const regionalChoice = playable.find((p) => regional[p] && !['accordion', 'taiko'].includes(p))
    let selected = regionalChoice ?? playable.find((p) => fitOctave(pitches, p) === 0)
    if (preferred && playable.includes(preferred)) selected = preferred
    selected ??= playable[0]
    if (!selected && role !== 'drums') {
      const fallback =
        role === 'bass'
          ? ([
              ...palette.bass,
              ...(style === 'mariachi' ? ['nylonGuitar'] : ['fingerBass', 'piano']),
            ] as Preset[])
          : ([...palette.pluck, ...palette.organ, ...palette.pad, 'piano'] as Preset[])
      selected =
        fallback.find((p) => fits(p) && fitOctave(pitches, p) === 0) ??
        fallback.find((p) => fits(p) && fitOctave(pitches, p) !== null)
    }
    if (!selected)
      throw new Error(`${id}/${track.id}: no playable octave in ${eligible.join(', ')}`)
    const octave = fitOctave(pitches, selected)!
    if (selected !== from) track.instrument = { preset: selected, params: {} }
    transposeTrack(doc, track, octave)
    if (selected !== from || octave)
      changes.push({ track: track.id, from, to: selected, role, octave })
    // Retain electronic drum voices, with style-specific timbre rather than invented presets.
    if (
      role === 'drums' &&
      selected === from &&
      ['hip-hop', 'reggaeton', 'house', 'synthwave', 'dancehall'].includes(style)
    ) {
      const patch: Record<string, number> =
        from === 'kick'
          ? { pitch: 42, sweep: 90, sweepDecay: 36, decay: 7 }
          : from === 'snare'
            ? { tone: 180, noise: 0.7, body: 0.28, noiseDecay: 24, toneDecay: 30 }
            : { decay: 95, level: 0.2 }
      const params = { ...track.instrument.params, ...patch }
      if (JSON.stringify(params) !== JSON.stringify(track.instrument.params)) {
        track.instrument.params = params
        changes.push({ track: track.id, from, to: selected, role, octave: 0 })
      }
    }
    if (
      role === 'drums' &&
      from === 'snare' &&
      ['lofi', 'jazz-lounge', 'bossa-nova'].includes(style)
    ) {
      track.instrument = {
        preset: 'snare',
        params: { tone: 170, noise: 0.85, body: 0.1, noiseDecay: 18, toneDecay: 40 },
      }
      const change = changes.find((c) => c.track === track.id)
      if (change) change.to = 'snare'
      else changes.push({ track: track.id, from, to: 'snare', role, octave: 0 })
    }
  }
  const retainedPolicy =
    style === 'ambient'
      ? 'Sustained synth beds, bell colours and synth bass are intentional ambient textures; the piece seed keeps the synth pluck.'
      : style === 'chiptune'
        ? 'Square-wave melodic and bass parts and synthesized drums define the chiptune sound; the piece seed keeps any synth pluck.'
        : 'The style palette explicitly retains these original synth or electric-keyboard voices.'
  return {
    doc,
    changes,
    lead,
    protected: false,
    ...(!changes.length
      ? {
          keptReason: `${style}: ${retainedPolicy} Primary lead ${lead}=${doc.tracks.find((t) => t.id === lead)!.instrument.preset}. Retained tracks: ${doc.tracks.map((t) => `${t.id}=${t.instrument.preset}`).join(', ')}.`,
        }
      : {}),
  }
}
