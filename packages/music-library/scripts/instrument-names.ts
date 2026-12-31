// SPDX-License-Identifier: Apache-2.0
/**
 * Track names that match the instrument (docs/spec/music-library.md, Re-orchestration,
 * Track names after re-orchestration): the generator named its tracks for the eleven
 * synth stand-ins ("Low strings", "Felt kick"); re-orchestration gave many of them a
 * real instrument ("Low strings" now plays finger bass, "Felt kick" a cajón). A track
 * whose name mentions an instrument or sound its preset is not is renamed to a short name
 * for its instrument or role ("Bass", "Cajón", "Choir"), from the names the editor
 * translates. Only names change; tracks still on a stand-in keep the generator's name.
 */
import type { InstrumentPreset, MusicDoc } from '@gladoffice/music-core'

type Preset = InstrumentPreset

/** The original synth voices the generator wrote for; their tracks are named for them. */
const STAND_INS = new Set<Preset>([
  'pluck',
  'bass',
  'epiano',
  'organ',
  'squareLead',
  'bell',
  'pad',
  'stringPad',
  'kick',
  'snare',
  'hat',
])

const set = (...groups: (Preset | Iterable<Preset>)[]) =>
  new Set<Preset>(groups.flatMap((g) => (typeof g === 'string' ? [g] : [...g])))

const SYNTHS: Preset[] = [
  'pluck',
  'pad',
  'bass',
  'squareLead',
  'sawLead',
  'supersaw',
  'sub808',
  'fmBass',
  'stringPad',
  'bell',
  'epiano',
]
const BOWED: Preset[] = [
  'stringSection',
  'stringPad',
  'violin',
  'viola',
  'cello',
  'fiddle',
  'erhu',
  'doubleBass',
]
const GUITARS: Preset[] = ['nylonGuitar', 'steelGuitar', 'cleanGuitar', 'distortionGuitar']
const PLUCKED: Preset[] = [
  ...GUITARS,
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
  'harp',
  'pluck',
]
/** a string instrument as the word "strings" means it: bowed, plucked or struck, not an electric bass */
const STRINGS = set(BOWED, PLUCKED, 'piano', 'harpsichord')
const MALLETS: Preset[] = [
  'marimba',
  'vibraphone',
  'xylophone',
  'glockenspiel',
  'celesta',
  'musicBox',
  'bell',
  'steelpan',
]
const BELLS = set('bell', 'glockenspiel', 'celesta', 'musicBox', 'vibraphone', 'triangle', 'gong')
const FLUTES: Preset[] = ['flute', 'dizi', 'shakuhachi', 'quena', 'ney']
const REEDS: Preset[] = [
  'clarinet',
  'saxophone',
  'accordion',
  'bandoneon',
  'harmonica',
  'organ',
  'bagpipe',
  'ney',
]
const BRASS: Preset[] = ['trumpet', 'brassSection', 'frenchHorn', 'trombone', 'tuba']
const WINDS = set(FLUTES, REEDS, BRASS)
const BASSES: Preset[] = ['fingerBass', 'slapBass', 'doubleBass', 'bass', 'sub808', 'fmBass']
const KIT_KICK: Preset[] = ['kick', 'kickDrum']
const KIT_SNARE: Preset[] = ['snare', 'snareDrum']
const KIT_HAT: Preset[] = ['hat', 'hiHat']
const CYMBALS: Preset[] = ['crash', 'ride', 'hat', 'hiHat', 'gong']
const DRUMS = set(
  KIT_KICK,
  KIT_SNARE,
  KIT_HAT,
  CYMBALS,
  'clap',
  'shaker',
  'tambourine',
  'toms',
  'cowbell',
  'woodblock',
  'triangle',
  'congas',
  'bongos',
  'djembe',
  'cajon',
  'tabla',
  'taiko',
  'timpani',
)
/** drums with a skin, struck by hand or stick */
const HAND_DRUMS: Preset[] = [
  'congas',
  'bongos',
  'djembe',
  'cajon',
  'tabla',
  'taiko',
  'toms',
  'timpani',
  'tambourine',
]

/**
 * The instruments and sounds a name can mention, each with the presets that play it.
 * Order matters: a phrase consumes its words, so "electric piano" is not also "piano".
 */
const SKINS = set(KIT_KICK, KIT_SNARE, HAND_DRUMS)
/** shaken and scraped: what a shaker's or scraper's name may be played by */
const SHAKEN = set('shaker', 'tambourine', 'woodblock', KIT_HAT, KIT_SNARE)
const TERMS: [RegExp, ReadonlySet<Preset>][] = [
  // brass the instrument, not the metal ("brass bells", "brass clock", "brass reed")
  [
    /\bbrass(?= *$| (?:section|melody|answers?|reply|replies|pulse|thirds|in thirds|stabs?|hits?|line|chords?|swells?|fanfare|call|counterline|unison|choir|band|edge)\b)/,
    set(BRASS),
  ],
  // keyboards
  [
    /\b(?:electric|e-) ?pianos?\b|\bepiano\b|\brhodes\b|\bwurli\w*|\belectric (?:keys|tines?)\b/,
    set('epiano'),
  ],
  // a thumb piano's tines: an electric piano, or the mallets and harps that stand in for an mbira
  [/\btines?\b/, set('epiano', MALLETS, 'harp', 'kora')],
  [/\btoy piano\b/, set('piano', 'celesta', 'musicBox', 'glockenspiel')],
  [/\bpianos?\b/, set('piano')],
  [/\breed organs?\b|\bharmonium\b/, set('organ', 'accordion', 'bandoneon', 'harmonica')],
  [/\bflute[- ](?:register|stop|drawbar) organ\b|\bflute organ\b/, set('organ')],
  [/\b(?:chip|console|pinball) organ\b/, set('organ', 'squareLead')],
  [/\borgans?\b|\bdrawbars?\b/, set('organ')],
  [/\bharpsichords?\b|\bclavinet\b|\bcembalo\b/, set('harpsichord')],
  [/\bcelesta\b/, set('celesta')],
  [/\bmusic[- ]box\b/, set('musicBox', 'celesta', 'glockenspiel', 'bell')],
  // mallets and bells
  [/\bmarimbas?\b/, set('marimba')],
  [/\bvibraphones?\b|\bvibes\b/, set('vibraphone')],
  [/\bxylophones?\b/, set('xylophone', 'marimba')],
  [/\bglock(?:enspiel)?s?\b/, set('glockenspiel')],
  [/\bsteel[- ]?(?:pans?|drums?)\b/, set('steelpan')],
  [/\bsleigh[- ]bells?\b/, set('shaker', 'tambourine')],
  [/\bcowbells?\b/, set('cowbell')],
  [/\bbell[- ](?:pattern|rhythm)\b/, DRUMS],
  [/\bbells?\b|\bchimes?\b/, BELLS],
  // strings
  [/\bstring[- ]?pads?\b/, set('stringPad', 'stringSection')],
  [/\bbowed\b|\bbows?\b/, set(BOWED)],
  [/\bpizzicato\b|\bpizz\b/, set(BOWED, PLUCKED)],
  [/\bviolins?\b|\bfiddles?\b/, set('violin', 'fiddle', 'stringSection')],
  [/\bviolas?\b/, set('viola', 'stringSection')],
  [/\b(?:violon)?cellos?\b/, set('cello', 'stringSection')],
  [
    /\bdouble[- ]bass\b|\bcontrabass\b|\bupright(?: bass)?\b|\bstring bass\b|\bacoustic bass\b/,
    set('doubleBass'),
  ],
  [
    /\bbass guitar\b|\belectric bass\b|\bfinger bass\b|\bslap bass\b/,
    set('fingerBass', 'slapBass'),
  ],
  [/\bsynth bass\b|\bsub[- ]?bass\b|\b808\b/, set('bass', 'sub808', 'fmBass')],
  [
    /\b(?:classical|nylon|steel|spanish|acoustic|rhythm|lead|jangle) guitars?\b|\bguitars?\b/,
    set(GUITARS),
  ],
  [/\bportuguese guitar\b/, set(GUITARS, 'mandolin')],
  [/\bbanjos?\b/, set('banjo')],
  [/\bmandolins?\b/, set('mandolin')],
  [/\bukuleles?\b|\buke\b/, set('ukulele')],
  [/\bharps?\b/, set('harp')],
  [/\bsitars?\b/, set('sitar')],
  [/\bkotos?\b/, set('koto')],
  [/\bguzheng\b/, set('guzheng')],
  [/\bpipa\b/, set('pipa')],
  [/\berhu\b/, set('erhu')],
  [/\bouds?\b/, set('oud')],
  [/\bkoras?\b/, set('kora')],
  [/\bcharangos?\b/, set('charango')],
  // instruments the registry does not have, with the presets that stand in for them
  [
    /\b(?:bouzouki|balalaika|domra|saz|lutes?|cavaquinho|vihuela|tres|cuatro|tiple|bandurria|ba[gğ]lama|tanbur|setar|dutar|dombra|tovshuur|gayageum|kayagum|yangqin|santur|qanun|kanun|zithers?|dulcimer|cimbalom|g?uqin|qin|shamisen|sanshin|biwa|krar|tumbi|tranh|kantele)\b/,
    set(PLUCKED, 'piano', 'harpsichord', 'marimba', 'vibraphone', 'celesta'),
  ],
  [
    /\b(?:haegeum|sarangi|morin khuur|nyckelharpa|hardanger|kemenche|rebab|gadulka|igil)\b/,
    set(BOWED),
  ],
  [
    /\b(?:bansuri|shehnai|duduk|zurna|kaval|pan ?pipes?|sheng|hulusi|xiao|suling|khene|fujara)\b/,
    WINDS,
  ],
  [
    /\b(?:balafon|gamelan|saron|bonang|gambang|ranat|khim|angklung|kalimba|mbira|balungan)\b/,
    set(MALLETS, 'harp', 'kora', 'gong'),
  ],
  [
    /\b(?:bodhr[aá]n|darbuka|doumbek|dhol(?:ak)?|tombak|zarb|davul|janggu|buk|kendang|surdo|tamborim|bombo|frame[- ]drums?|daf|bendir|riq|pandeiro|timbales|udu)\b|\bskins?\b|\bhand[- ]drums?\b/,
    SKINS,
  ],
  [/\b(?:guacharaca|g[uü]iro|caxixi|shekere|ganza|cabasa|rubboard|scraper)\b/, SHAKEN],
  [/\bstrings?\b/, STRINGS],
  [
    /\b(?:finger)?(?:plucks?|plucked|picked|picking)\b|\bstrum\w*/,
    set(PLUCKED, BASSES, BOWED, 'harpsichord'),
  ],
  [/\bhammered\b|\bstruck\b/, set('piano', MALLETS, 'timpani', 'gong')],
  [/\bkeys\b|\bkeyboards?\b/, set('piano', 'epiano', 'organ', 'harpsichord', 'accordion', MALLETS)],
  [/\bmallets?\b/, set(MALLETS, 'timpani', 'gong', 'toms', 'taiko')],
  [/\bpipes?\b/, set(WINDS, 'organ')],
  // winds
  [/\bflutes?\b|\bwhistles?\b|\brecorders?\b|\bpiccolo\b/, set(FLUTES)],
  [/\bdizi\b/, set('dizi', 'flute')],
  [/\bshakuhachi\b/, set('shakuhachi', 'flute')],
  [/\bquena\b/, set('quena', 'flute')],
  [/\bney\b/, set('ney', 'flute')],
  [/\bclarinets?\b/, set('clarinet')],
  [/\bsax(?:ophone)?s?\b/, set('saxophone')],
  [/\bharmonicas?\b/, set('harmonica')],
  [/\baccordions?\b|\bconcertina\b|\bsqueezebox\b/, set('accordion', 'bandoneon')],
  [/\bbandoneons?\b/, set('bandoneon', 'accordion')],
  [/\bbagpipes?\b/, set('bagpipe')],
  [/\breed flutes?\b/, set(FLUTES)],
  [/\breeds?\b/, set(REEDS)],
  [/\btrumpets?\b|\bcornets?\b|\bflugelhorns?\b/, set('trumpet', 'brassSection')],
  [/\btrombones?\b/, set('trombone', 'brassSection')],
  [/\btubas?\b|\bsousaphone\b/, set('tuba', 'brassSection')],
  [/\bhorns?\b/, set(BRASS, 'saxophone', 'clarinet')],
  // voices
  [/\bchoirs?\b|\bchoral\b|\bvocals?\b|\baahs?\b|\boohs?\b|\bsingers?\b/, set('choir')],
  // synths
  [
    /\bsynth\w*|\banalog(?:ue)?\b|\bsupersaw\b|\bsaw\b|\bsquare\b|\bchip(?:tune)?\b|\b8-bit\b|\bfm\b|\bsine\b/,
    set(SYNTHS),
  ],
  // drums
  [/\bdrum[- ]machine\b/, set('kick', 'snare', 'hat', 'clap')],
  [/\bkick(?: drum)?s?\b|\bbass drum\b/, set(KIT_KICK)],
  [/\bsnares?(?: drum)?\b/, set(KIT_SNARE)],
  [/\bhi-?hats?\b|\bhihats?\b|\bhats?\b/, set(KIT_HAT)],
  [/\b(?:hand)?claps?\b/, set('clap')],
  [/\bride cymbal\b|\bride\b/, set('ride')],
  [/\bcrash(?: cymbal)?s?\b/, set('crash')],
  [/\bcymbals?\b/, set(CYMBALS)],
  [/\btom-?toms?\b|\bfloor toms?\b|\btoms?\b/, set('toms')],
  [/\bcongas?\b|\btumbadoras?\b/, set('congas')],
  [/\bbongos?\b/, set('bongos')],
  [/\bdjembes?\b/, set('djembe')],
  [/\bcaj[oó]n(?:es)?\b/, set('cajon')],
  [/\btablas?\b/, set('tabla')],
  [/\btaiko\b/, set('taiko')],
  [/\btimpani\b|\bkettle ?drums?\b/, set('timpani')],
  [/\bgongs?\b/, set('gong')],
  [/\bshakers?\b|\bmaracas?\b/, set('shaker')],
  [/\btambourines?\b/, set('tambourine')],
  [/\bwood ?blocks?\b|\btemple blocks?\b|\bclaves?\b/, set('woodblock')],
  [/\btriangles?\b/, set('triangle')],
  [
    /(?<!cup )\brim(?:shots?|s|[- ]?clicks?)?\b|\bcross-?stick\b|\bside-?stick\b/,
    set(KIT_SNARE, 'woodblock', HAND_DRUMS),
  ],
  // brushes on a kit, or a brushed strum on a plucked instrument
  [/\bbrush(?:es|ed)?\b/, set(KIT_SNARE, KIT_HAT, 'toms', 'crash', 'ride', PLUCKED)],
  [/\bdrums?\b/, DRUMS],
]

/** What a name says it is: the names of the instruments it mentions and their presets. */
function mentions(name: string): { words: string; presets: ReadonlySet<Preset> }[] {
  // "sitar-like", "acoustic-style": the name says it is an approximation, so it fits
  let rest = ` ${name.toLowerCase().replace(/\b[\p{L}-]+-(?:like|style)\b/gu, ' ')} `
  const found: { words: string; presets: ReadonlySet<Preset> }[] = []
  for (const [pattern, presets] of TERMS) {
    const global = new RegExp(pattern.source, 'gu')
    rest = rest.replace(global, (words) => {
      found.push({ words, presets })
      return ' '
    })
  }
  return found
}

/**
 * Names that keep their meaning whatever plays them (owner, 2026-11-02): a named part of
 * an mbira or gamelan piece ("Kushaura — warm electric tines", "Kendang pulse / kick",
 * "Middle bell / balungan"), a rhythm pattern ("Son clave") and a clap ("Palm clap",
 * "Handclap snare", "Dry handclap-like snare").
 */
const KEPT =
  /\b(?:kushaura|kutsinhira|kendang|balungan|saron|bonang|kenong|kempul|peking|slenthem|clave|(?:hand|palm )?claps?|palmas)\b/i
/** Another track named as context: "Fiddle beside the whistle", "Low horn joining the duet". */
const CONTEXT =
  /\b(?:beside|alongside|behind|under|over|against|after|before|joining|doubling|following|with) the [\p{L}-]+(?: [\p{L}-]+)?/giu

/** The words of a track name that its preset does not play, or none. */
export function mismatchedWords(name: string, preset: Preset): string[] {
  if (STAND_INS.has(preset) || KEPT.test(name)) return []
  return mentions(name.replace(CONTEXT, ' '))
    .filter(({ presets }) => !presets.has(preset))
    .map(({ words }) => words)
}

/** The short names the editor translates (apps/music/src/names.ts), by preset. */
const INSTRUMENT_NAME: Partial<Record<Preset, string>> = {
  piano: 'Piano',
  epiano: 'Electric piano',
  organ: 'Organ',
  harpsichord: 'Harpsichord',
  celesta: 'Celesta',
  musicBox: 'Music box',
  vibraphone: 'Vibraphone',
  marimba: 'Marimba',
  xylophone: 'Xylophone',
  glockenspiel: 'Glockenspiel',
  steelpan: 'Steelpan',
  accordion: 'Accordion',
  bandoneon: 'Bandoneon',
  nylonGuitar: 'Guitar',
  steelGuitar: 'Guitar',
  cleanGuitar: 'Guitar',
  distortionGuitar: 'Guitar',
  harp: 'Harp',
  banjo: 'Banjo',
  mandolin: 'Mandolin',
  ukulele: 'Ukulele',
  oud: 'Oud',
  kora: 'Kora',
  charango: 'Charango',
  sitar: 'Sitar',
  koto: 'Koto',
  guzheng: 'Guzheng',
  pipa: 'Pipa',
  violin: 'Violin',
  viola: 'Viola',
  cello: 'Cello',
  doubleBass: 'Double bass',
  stringSection: 'String section',
  erhu: 'Erhu',
  fiddle: 'Fiddle',
  flute: 'Flute',
  dizi: 'Dizi',
  shakuhachi: 'Shakuhachi',
  quena: 'Quena',
  ney: 'Ney',
  clarinet: 'Clarinet',
  saxophone: 'Saxophone',
  harmonica: 'Harmonica',
  trumpet: 'Trumpet',
  brassSection: 'Brass section',
  frenchHorn: 'Horn',
  trombone: 'Trombone',
  tuba: 'Tuba',
  bagpipe: 'Bagpipe',
  choir: 'Choir',
  singer: 'Robot singer',
  singerHigh: 'Robot singer, high',
  sawLead: 'Saw lead',
  supersaw: 'Supersaw',
  kickDrum: 'Kick',
  snareDrum: 'Snare',
  hiHat: 'Hat',
  clap: 'Clap',
  shaker: 'Shaker',
  tambourine: 'Tambourine',
  toms: 'Toms',
  crash: 'Crash cymbal',
  ride: 'Ride cymbal',
  cowbell: 'Cowbell',
  woodblock: 'Woodblock',
  triangle: 'Triangle',
  congas: 'Congas',
  bongos: 'Bongos',
  djembe: 'Djembe',
  cajon: 'Cajón',
  tabla: 'Tabla',
  taiko: 'Taiko',
  timpani: 'Timpani',
  gong: 'Gong',
}
export const INSTRUMENT_NAMES = new Set(Object.values(INSTRUMENT_NAME))

/** The new name's base: "Bass" for a bass instrument or a bass part, else the instrument. */
function baseName(name: string, preset: Preset): string {
  if (DRUMS.has(preset)) return INSTRUMENT_NAME[preset]!
  const bassPart = /\bbass\b(?! drum)/i.test(name)
  if (bassPart || (BASSES.includes(preset) && preset !== 'doubleBass')) return 'Bass'
  const instrument = INSTRUMENT_NAME[preset]
  if (!instrument) throw new Error(`no track name for preset ${preset}`)
  return instrument
}

export interface Rename {
  track: string
  from: string
  to: string
  preset: Preset
  /** the words of the old name the preset does not play */
  words: string[]
}

/**
 * The score with every track whose name mentions an instrument its preset is not renamed,
 * and the renames. Tracks renamed to one name are numbered in track order ("Choir 1",
 * "Choir 2"), from 2 when a kept track already has the name. Notes, instruments and mix
 * are untouched; a second pass changes nothing.
 */
export function nameTracksByInstrument(doc: MusicDoc): { doc: MusicDoc; renames: Rename[] } {
  const renames: (Rename & { index: number })[] = []
  doc.tracks.forEach((track, index) => {
    const words = mismatchedWords(track.name, track.instrument.preset)
    if (!words.length) return
    const to = baseName(track.name, track.instrument.preset)
    renames.push({
      index,
      track: track.id,
      from: track.name,
      to,
      preset: track.instrument.preset,
      words,
    })
  })
  if (!renames.length) return { doc, renames }
  const names = doc.tracks.map((track) => track.name)
  const kept = new Set(names.filter((_, i) => !renames.some((r) => r.index === i)))
  const bases = new Set(renames.map((r) => r.to))
  for (const base of bases) {
    const group = renames.filter((r) => r.to === base)
    let n = kept.has(base) ? 2 : 1
    for (const rename of group) {
      if (group.length === 1 && !kept.has(base)) break
      while (kept.has(`${base} ${n}`)) n++
      rename.to = `${base} ${n++}`
    }
  }
  for (const rename of renames) names[rename.index] = rename.to
  return {
    doc: { ...doc, tracks: doc.tracks.map((track, i) => ({ ...track, name: names[i]! })) },
    renames: renames.map(({ index: _, ...rename }) => rename),
  }
}
