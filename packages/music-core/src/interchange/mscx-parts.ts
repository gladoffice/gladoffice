// SPDX-License-Identifier: Apache-2.0
/** The pieces of a `.mscx` file on their own: texts, lengths, marks' names, clefs and symbols (mscx.ts). */
import { child, children, value, type Xml } from './musicxml-xml'

export const DIVISIONS = 480
export const WHOLE = 4 * DIVISIONS

export const el = (
  name: string,
  attrs: Record<string, string> = {},
  ...kids: (Xml | false)[]
): Xml => ({
  name,
  attrs,
  children: kids.filter((k) => k !== false),
  text: '',
})
export const leaf = (
  name: string,
  text: string | number,
  attrs: Record<string, string> = {},
): Xml => ({
  name,
  attrs,
  children: [],
  text: String(text),
})

/** "3/8" of a whole note in ticks. */
export const fraction = (text: string): number => {
  const [n, d = 1] = text.split('/').map(Number)
  return (n! / d) * WHOLE || 0
}

/** A music glyph inside a text: a character of its font, or any named one until the text is read. */
const GLYPH = '\u{e000}'
export const GLYPHS = /[\ue000-\uf8ff]/g
/** The letters of a dynamic mark, by the names and characters of their glyphs. */
const LETTERS: Record<string, string> = {
  dynamicPiano: 'p',
  dynamicMezzo: 'm',
  dynamicForte: 'f',
  dynamicRinforzando: 'r',
  dynamicSforzando: 's',
  dynamicZ: 'z',
  '\ue520': 'p',
  '\ue521': 'm',
  '\ue522': 'f',
  '\ue523': 'r',
  '\ue524': 's',
  '\ue525': 'z',
}
/** The accidentals of a text beside a trill or a turn, as `readDirection` knows them. */
const SIGNS: Record<string, string> = {
  accidentalFlat: '♭',
  accidentalNatural: '♮',
  accidentalSharp: '♯',
  '\ue260': '♭',
  '\ue261': '♮',
  '\ue262': '♯',
}
/** Stands after each letter of a dynamic mark until its text is read: "f" and "espress." are two words. */
const END = '\u{f8ff}'
/**
 * The file with the formatting inside its texts taken out, so that a text is one string:
 * the tree keeps no order between an element's text and its children.
 */
export const plainTexts = (xml: string): string =>
  xml.replace(/<(text|beginText|longName)>([\s\S]*?)<\/\1>/g, (_, name: string, text: string) => {
    const plain = text
      .replace(/<sym>\s*lyricsElision\w*\s*<\/sym>/g, '\u203f')
      .replace(/[\ue550-\ue553]/g, '\u203f')
      .replace(/<sym>\s*(\w+)\s*<\/sym>/g, (_, glyph: string) =>
        LETTERS[glyph] ? LETTERS[glyph] + END : (SIGNS[glyph] ?? GLYPH),
      )
      .replace(/[\ue520-\ue525]/g, (glyph) => LETTERS[glyph]! + END)
      .replace(/[\ue260-\ue262]/g, (glyph) => SIGNS[glyph]!)
      .replace(/<[^>]*>/g, '')
      .replace(/\uf8ff(?=[pmfrsz]\uf8ff)/g, '')
      .replace(/\uf8ff(?=\p{L})/gu, ' ')
      .replaceAll(END, '')
    return `<${name}>${plain}</${name}>`
  })
export const hidden = (node: Xml | undefined) => value(node, 'visible') === '0'
export const words = (node: Xml | undefined, name = 'text') =>
  value(node, name).replace(GLYPHS, '').replace(/\s+/g, ' ').trim()
/** A tempo's words without its metronome mark ("Allegro (♩ = 120)"). */
export const tempoWords = (node: Xml) =>
  value(node, 'text')
    .replace(/\(?\s*[\ue000-\uf8ff][\ue000-\uf8ff\s.]*=\s*[^)\s]*\s*\)?/g, '')
    .replace(GLYPHS, '')
    .replace(/\s+/g, ' ')
    .trim()

const TICKS: Record<string, number> = {
  long: 4 * WHOLE,
  breve: 2 * WHOLE,
  whole: WHOLE,
  half: WHOLE / 2,
  quarter: WHOLE / 4,
  eighth: WHOLE / 8,
  '16th': WHOLE / 16,
  '32nd': WHOLE / 32,
  '64th': WHOLE / 64,
  '128th': WHOLE / 128,
}
export const GRACES = ['acciaccatura', 'appoggiatura', 'grace4', 'grace16', 'grace32']
export const GRACES_AFTER = ['grace8after', 'grace16after', 'grace32after']

/** The marks inside an articulation's name (`articTenutoStaccatoAbove`), in MusicXML's names. */
export const ARTICULATIONS: [RegExp, string][] = [
  [/Staccatissimo/, 'staccatissimo'],
  [/Staccato/, 'staccato'],
  [/Tenuto/, 'tenuto'],
  [/SoftAccent/, 'soft-accent'],
  [/(?<!Soft)Accent/, 'accent'],
  [/Marcato/, 'strong-accent'],
  [/^artic(?:LoureA|Portato)/, 'detached-legato'],
]
export const ORNAMENTS: Record<string, string> = {
  ornamentTrill: 'trill-mark',
  ornamentTurn: 'turn',
  ornamentTurnInverted: 'inverted-turn',
  ornamentTurnSlash: 'inverted-turn',
  ornamentMordent: 'mordent',
  ornamentShortTrill: 'inverted-mordent',
  ornamentMordentInverted: 'inverted-mordent',
}
export const TECHNICAL: Record<string, string> = {
  stringsUpBow: 'up-bow',
  stringsDownBow: 'down-bow',
  stringsHarmonic: 'harmonic',
  brassMuteClosed: 'stopped',
  brassMuteOpen: 'open-string',
}
export const ACCIDENTALS: Record<string, string> = {
  accidentalSharp: 'sharp',
  accidentalFlat: 'flat',
  accidentalNatural: 'natural',
  accidentalDoubleSharp: 'double-sharp',
  accidentalDoubleFlat: 'flat-flat',
}
export const BAR_STYLES: Record<string, string> = {
  double: 'light-light',
  end: 'light-heavy',
  dashed: 'dashed',
  dotted: 'dotted',
}
/** An octave line's semitones; MuseScore 3 numbers the kinds in this order. */
export const OCTAVES: Record<string, number> = {
  '8va': 12,
  '8vb': -12,
  '15ma': 24,
  '15mb': -24,
  0: 12,
  1: -12,
  2: 24,
  3: -24,
}
/** What only places or draws something the importer lays out itself, or repeats what it reads. */
export const LAYOUT = new Set(
  (
    'eid linkedTo linked linkedMain Beam BeamMode StemDirection Stem Hook noStem stemless small mag offset ' +
    'visible autoplace color placement track dots durationType duration staffMove NoteDot Accidental pitch tpc ' +
    'tpc2 play velocity veloType veloOffset Events mirror dotPosition headType fixed fixedLine showCourtesySig ' +
    'headScheme LayoutBreak stretch irregular vspacerUp vspacerDown vspacerFixed measureNumberMode ' +
    'measureNumberOffset MeasureNumber breakMultiMeasureRest startRepeat endRepeat Marker Jump voice ' +
    'noOffset Number DurationElement stemDirection isHeader crossMeasure showMeasureNumber'
  ).split(' '),
)

export const CREATORS = new Set(['composer', 'lyricist', 'poet', 'arranger', 'translator'])

/** The written length of a chord or rest, before its tuplets. */
export function writtenTicks(node: Xml): number {
  const exact = value(node, 'duration')
  const dots = Number(value(node, 'dots')) || 0
  if (node.children.some((c) => GRACES.includes(c.name) || GRACES_AFTER.includes(c.name))) return 0
  return exact ? fraction(exact) : (TICKS[value(node, 'durationType')] ?? 0) * (2 - 2 ** -dots)
}
/** Where each child of a `<voice>` stands in its measure, whose staff's own meter runs `speed` times as fast. */
export function positions(voice: Xml, speed = 1): Map<Xml, number> {
  const out = new Map<Xml, number>()
  const ratios = [1 / speed]
  let at = 0
  for (const node of voice.children) {
    out.set(node, at)
    if (node.name === 'Tuplet')
      ratios.push(Number(value(node, 'normalNotes')) / Number(value(node, 'actualNotes')) || 1)
    else if (node.name === 'endTuplet') ratios.pop()
    else if (node.name === 'location') at += fraction(value(node, 'fractions') || '0')
    else if (node.name === 'Chord' || node.name === 'Rest')
      at += ratios.reduce((ticks, r) => ticks * r, writtenTicks(node))
  }
  return out
}

export const drumName = (instrument: Xml | undefined, pitch: number) =>
  value(
    children(instrument, 'Drum').find((d) => d.attrs.pitch === String(pitch)),
    'name',
  ) || `Drum ${pitch}`

export const jumpMark = (type: Xml, sound: Record<string, string>): Xml =>
  el('direction', {}, el('direction-type', {}, type), el('sound', sound))

export const clefName = (node: Xml) => value(node, 'concertClefType') || 'G'
/** "F8vb" as a MusicXML clef of a staff counted from 0. */
export function clef(name: string, staff: number): Xml {
  const [, sign = 'G', line, octave] = /^([GFC])(\d)?_?(8v[ab]|15m[ab])?/.exec(name) ?? []
  const drums = /^PERC/.test(name)
  const change = octave ? (octave.startsWith('8') ? 1 : 2) * (octave.endsWith('b') ? -1 : 1) : 0
  return el(
    'clef',
    { number: String(staff + 1) },
    leaf('sign', drums ? 'percussion' : sign),
    !drums && leaf('line', line ?? { G: 2, F: 4, C: 3 }[sign]!),
    change !== 0 && leaf('clef-octave-change', change),
  )
}

/** A chord symbol; none for a text without a root (figures are typed as chord symbols too). */
export function harmony(node: Xml): Xml | undefined {
  const info = child(node, 'harmonyInfo') ?? node
  const place = (name: string, text: string): Xml => {
    const fifths = Number(text) - 13
    const alter = Math.floor(fifths / 7)
    return el(
      name,
      {},
      leaf(`${name}-step`, 'FCGDAEB'[fifths - 7 * alter]!),
      alter !== 0 && leaf(`${name}-alter`, alter),
    )
  }
  const root = value(info, 'root')
  if (!root || !(Number(root) > -9)) return undefined
  const bass = value(info, 'base') || value(info, 'bass')
  const name = value(info, 'name')
    .replace(/^(?:\^|t|Ma)(?=\d|$)/, 'maj')
    .replace(/^(?:-|mi(?!n))/, 'm')
    .replace(/^o/, 'dim')
    .replace(/^0\d*$/, 'm7b5')
  return el(
    'harmony',
    {},
    place('root', root),
    leaf('kind', name ? 'other' : 'major', { text: name }),
    !!bass && Number(bass) > -9 && place('bass', bass),
  )
}
