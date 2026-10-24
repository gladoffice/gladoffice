// SPDX-License-Identifier: Apache-2.0
/** Deterministic style/role orchestration. No file access or audio rendering. */
import {
  arrange,
  DRUM_PRESETS,
  PRESETS,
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
styles('ambient meditation music-box suspense cinematic', {
  pluck: ['harp', 'nylonGuitar'],
  organ: ['choir', 'stringSection', 'piano'],
  lead: ['flute', 'cello', 'violin'],
  bass: ['doubleBass', 'cello'],
  kit: ['timpani', 'toms', 'shaker'],
})
styles('warm-acoustic pastoral game-cozy game-puzzle game-jingles corporate holiday', {
  pluck: ['nylonGuitar', 'steelGuitar', 'harp', 'mandolin', 'ukulele'],
  organ: ['accordion', 'piano'],
  bass: ['fingerBass', 'doubleBass'],
  kit: ['cajon', 'snareDrum', 'shaker'],
})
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
  'light-electronic house synthwave chiptune k-pop tropical-house hip-hop reggaeton dancehall game-menu game-battle game-adventure',
  {
    pluck: ['cleanGuitar', 'steelGuitar', 'nylonGuitar'],
    lead: ['sawLead', 'supersaw', 'brassSection', 'saxophone'],
    organ: ['piano', 'choir'],
    bass: ['fingerBass', 'sub808'],
    pad: ['stringSection', 'choir'],
    kit: ['kick', 'snare', 'hat'],
  },
)
styles('cantopop c-pop j-pop-anime', {
  pluck: ['steelGuitar', 'nylonGuitar', 'cleanGuitar'],
  lead: ['violin', 'flute', 'saxophone'],
  organ: ['piano', 'stringSection'],
  bass: ['fingerBass'],
})
styles('chinese-jiangnan chinese-festive', {
  pluck: ['guzheng', 'pipa'],
  lead: ['dizi', 'erhu'],
  organ: ['erhu', 'guzheng'],
  bell: ['marimba', 'glockenspiel'],
  bass: ['doubleBass', 'cello'],
  pad: ['stringSection', 'cello'],
  kit: ['taiko', 'woodblock', 'triangle'],
})
styles('east-asian', {
  pluck: ['guzheng', 'pipa', 'koto'],
  lead: ['dizi', 'erhu', 'shakuhachi'],
  organ: ['erhu', 'piano'],
  bass: ['doubleBass', 'cello'],
  pad: ['stringSection', 'choir'],
  kit: ['taiko', 'woodblock', 'shaker'],
})
styles('japanese-traditional okinawan', {
  pluck: ['koto', 'koto', 'harp'],
  lead: ['shakuhachi', 'flute'],
  organ: ['shakuhachi', 'piano'],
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
  organ: ['accordion', 'piano'],
  bass: ['doubleBass'],
  pad: ['stringSection', 'violin'],
  kit: ['toms', 'snareDrum', 'tambourine'],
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

const regional: Partial<Record<Preset, string[]>> = {
  guzheng: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  pipa: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  erhu: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  dizi: ['chinese-jiangnan', 'chinese-festive', 'east-asian'],
  koto: ['japanese-traditional', 'okinawan', 'east-asian'],
  shakuhachi: ['japanese-traditional', 'okinawan', 'east-asian'],
  oud: ['arabic', 'persian', 'turkish'],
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
  'ambient chillout light-electronic house synthwave chiptune k-pop tropical-house dancehall game-battle game-adventure game-menu game-puzzle game-jingles'.split(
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
  'chiptune synthwave light-electronic game-battle game-adventure game-menu game-puzzle game-jingles'.split(
    ' ',
  ),
)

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
      /^(lead|melody|main|rh)$/.test(t.id) || /main melody|right hand|lead melody/i.test(t.name),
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

function choices(
  preset: Preset,
  role: Role,
  style: string,
  id: string,
  palette: Palette,
): Preset[] {
  const keep = hash(`${id}:${preset}`) % 100
  if (role === 'drums') return [palette.kit[preset === 'kick' ? 0 : preset === 'snare' ? 1 : 2]]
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
    return { doc, changes: [], lead, protected: true }
  const palette = palettes[style]
  if (!palette) throw new Error(`No orchestration palette for style ${style}`)
  const arranged = arrange(input)
  const changes: TrackChange[] = []
  const standIns = new Set(
    'pluck bass epiano organ squareLead bell pad stringPad kick snare hat'.split(' '),
  )
  for (const track of doc.tracks) {
    const from = track.instrument.preset
    if (!standIns.has(from)) continue
    const role = roleOf(track, lead)
    const pitches = trackPitches(input, track.id, arranged)
    const candidates = choices(from, role, style, id, palette)
    const start = hash(`${id}:${role}:${track.id}`) % candidates.length
    const rotated = candidates.map((_, i) => candidates[(start + i) % candidates.length]!)
    // A track explicitly named after an available instrument takes that voice in its own culture.
    const named = (Object.keys(PRESETS) as Preset[])
      .flatMap((p) => {
        if (
          standIns.has(p) ||
          !regionalAllowed(p, style) ||
          (role !== 'drums' && DRUM_PRESETS.includes(p))
        )
          return []
        const match = new RegExp(`\\b${p.replace(/([A-Z])/g, ' $1').toLowerCase()}\\b`, 'i').exec(
          track.name,
        )
        return match ? [{ preset: p, at: match.index }] : []
      })
      .sort((a, b) => a.at - b.at)[0]?.preset
    const eligible = named && candidates[0] !== from ? [named, ...rotated] : rotated
    const playable = eligible.filter((p) => fitOctave(pitches, p) !== null)
    const regionalChoice = playable.find((p) => regional[p])
    let selected = regionalChoice ?? eligible.find((p) => fitOctave(pitches, p) === 0)
    if (named && eligible[0] === named && fitOctave(pitches, named) !== null) selected = named
    selected ??= eligible.find((p) => fitOctave(pitches, p) !== null)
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
  return { doc, changes, lead, protected: false }
}
