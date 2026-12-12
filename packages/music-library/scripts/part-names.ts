// SPDX-License-Identifier: Apache-2.0
/**
 * Track names of imported pieces (docs/spec/music-library.md, Classical pieces, Track
 * names): a track is named by its part ("Violin I", "Cello", "Soprano", "Right hand"),
 * in plain English, never by the instrument that plays it, which the instrument setting
 * shows. `partNames` turns the names a source encoding gives its parts (score part names
 * in several languages, LilyPond staff and voice ids, a keyboard part's staves) into
 * those names by mechanical rules. Notes, instruments and mix are untouched.
 */

/** The presets that play a keyboard part's staves as tracks of their own. */
const KEYBOARDS = new Set(['piano', 'epiano', 'harpsichord', 'organ', 'harp', 'celesta'])
/** Keyboard parts named after their instrument: alone in a piece, their staves are just hands. */
const KEYBOARD_PARTS = new Set(['Piano', 'Harpsichord', 'Organ'])

/** Source words (lower case, numbers and keys removed) → the standard English part. */
const SYNONYMS: [RegExp, string][] = [
  [/^(?:flauto piccolo|piccolos?|ottavino)$/, 'Piccolo'],
  [/^(?:flutes?|flauto|flauti|flauta|traverso)$/, 'Flute'],
  [/^(?:oboes?|oboi)$/, 'Oboe'],
  [/^(?:english horn|cor anglais|corno inglese)$/, 'English horn'],
  [/^(?:bass ?clarinets?)$/, 'Bass clarinet'],
  [/^(?:clarinets?|clarinetto|clarinetti|clarinete)$/, 'Clarinet'],
  [/^(?:corni di bassetto|basset horns?)$/, 'Basset horn'],
  [/^(?:contrabassoons?|double bassoons?)$/, 'Contrabassoon'],
  [/^(?:bassoons?|fagotto|fagotti|faggotti|fagot)$/, 'Bassoon'],
  [/^(?:horns?|french horns?|corno|corni)$/, 'Horn'],
  [/^(?:trumpets?|tromba|trombe|clarino)$/, 'Trumpet'],
  [/^(?:alto trombones?)$/, 'Alto trombone'],
  [/^(?:tenor trombones?)$/, 'Tenor trombone'],
  [/^(?:bass trombones?|trombone 3 bass trombone)$/, 'Bass trombone'],
  [/^(?:trombones?)$/, 'Trombone'],
  [/^(?:tubas?|bass tuba)$/, 'Tuba'],
  [/^(?:tenor tuba)$/, 'Tenor tuba'],
  [/^(?:timpani)$/, 'Timpani'],
  [/^(?:triangle|triangolo)$/, 'Triangle'],
  [/^(?:cymbals?|piatti)$/, 'Cymbals'],
  [/^(?:bass drum|gran cassa|g cassa)$/, 'Bass drum'],
  [/^(?:snare drum|tamburo rullante)$/, 'Snare drum'],
  [/^(?:tambourine)$/, 'Tambourine'],
  [/^(?:castanets)$/, 'Castanets'],
  [/^(?:tom ?toms)$/, 'Tom-toms'],
  [/^(?:xylophone)$/, 'Xylophone'],
  [/^(?:glockenspiel|orff alto glockenspiel, glockenspiel)$/, 'Glockenspiel'],
  [/^(?:celesta)$/, 'Celesta'],
  [/^(?:harps?)$/, 'Harp'],
  [/^(?:percussion)$/, 'Percussion'],
  [/^(?:pianoforte|piano|grand piano|鋼琴|钢琴|グランドピアノ)$/, 'Piano'],
  [/^(?:harpsichord|cembalo|clavicémbalo)$/, 'Harpsichord'],
  [/^(?:organ|orgel)$/, 'Organ'],
  [/^(?:guitar|guitare classique|klassieke gitaar)$/, 'Guitar'],
  [/^(?:solo violin|violin solo|violino principale)$/, 'Solo violin'],
  [/^(?:violoncello soli|violoncello solo)$/, 'Solo cello'],
  [/^(?:violins?|violino|violini|violine|violines|vl)$/, 'Violin'],
  [/^(?:violas?|viole|bratsche|bratsj)$/, 'Viola'],
  [/^(?:cellos?|violoncellos?|violoncelli|violonchelos|vcl)$/, 'Cello'],
  [/^(?:violoncello e basso)$/, 'Cello and bass'],
  [/^(?:violoncello,? basso ed organo)$/, 'Cello, bass and organ'],
  [/^(?:basso ed organo)$/, 'Bass and organ'],
  [
    /^(?:double ?bass(?:es)?|contrabass(?:es)?|contrabassi|contrabasso|contrabajos|kontrabass)$/,
    'Double bass',
  ],
  [/^(?:violone)$/, 'Violone'],
  [/^(?:continuo)$/, 'Continuo'],
  [/^(?:sop|sopranos?)$/, 'Soprano'],
  [/^(?:altos?)$/, 'Alto'],
  [/^(?:tenors?|tenore)$/, 'Tenor'],
  [/^(?:voice|voix|singstimme|singstimme voice|mel staff)$/, 'Voice'],
]
/** Bass voices: only beside other voice parts, else "Basso" is a string part and stays. */
const BASS_VOICE = /^(?:bass(?:es)?|basso|bassi)$/
const VOICE_PARTS = new Set(['Soprano', 'Alto', 'Tenor'])

/** LilyPond ids of a keyboard part's upper and lower staff, with a voice number. */
const UPPER = /^(?:up|upper|rh|right|right hand|treble|dessus|derecha)(?: (i{1,3}|\d))?$/
const LOWER = /^(?:down|lower|lh|left|left hand|basse|izquierda)(?: (i{1,3}|\d))?$/

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']
const ORDINALS: Record<string, string> = { '1st': 'I', '2nd': 'II', '3rd': 'III', '4th': 'IV' }
/** A key: a transposing instrument's or the timpani's tuning, not the part. */
const KEY =
  '(?:H\\.Fis|Fis|Es|As|Re|La|Do|Mi|Sol|Fa|Si|RE|LA|DO|MI|SOL|FA|SI|[A-H](?:♭|♮|♯|#|b)?)(?![\\wà-ÿ])'
const KEY_NAMES: Record<string, string> = {
  Bb: 'B♭',
  Eb: 'E♭',
  Es: 'E♭',
  As: 'A♭',
  H: 'B',
  Fis: 'F♯',
  Re: 'D',
  RE: 'D',
  La: 'A',
  LA: 'A',
  Do: 'C',
  DO: 'C',
  Mi: 'E',
  MI: 'E',
  Sol: 'G',
  SOL: 'G',
  Fa: 'F',
  FA: 'F',
}
const NUMBER = '(?:I{1,3}|IV|V|VI|\\d+)'

interface Cleaned {
  name: string
  /** the key the source named with the part ("in A"), kept only to tell two parts apart */
  key?: string
  /** a name chosen on purpose: no rule rewrites or numbers it */
  fixed?: boolean
}

/** One source name, cleaned: entities, scripts, ids, keys and punctuation. */
function clean(raw: string): Cleaned {
  let name = raw
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  // a Korean, Chinese or Japanese instrument name before the English part: "바이올린, 1st Violins"
  name = name.replace(/^[^,]*[ᄀ-ᇿ぀-ヿ㄰-㆏㐀-鿿가-힯][^,]*,\s*(.+)$/, '$1')
  // a LilyPond "Staff:Voice" id: the staff names the part, else the voice
  const id = /^([^\s:]*):([^\s:]*)$/.exec(name)
  if (id) name = id[1] || id[2]!
  // the words of ids: "violiniI", "SoloViolinII", "violino1", "upII"
  name = name
    .split(' ')
    .map((word) =>
      word.replace(/([a-zà-ÿ])([A-Z])/g, '$1 $2').replace(/^([A-Za-z]{3,})(\d)$/, '$1 $2'),
    )
    .join(' ')
  // "Continuo RH": a keyboard part's hands
  name = name.replace(/^(.+) RH$/, '$1 right hand').replace(/^(.+) LH$/, '$1 left hand')
  // "Piano (Violin I)": a part played on another instrument, named so on purpose (the
  // Canon, owner 2026-10-25); it already names the part and stays as it is
  const played = /^(\S+) \((.+)\)$/.exec(name)
  if (played && standard(played[2]!)) {
    // "Singstimme (Voice)": the same part named in two languages, not another instrument
    if (standard(played[1]!) === standard(played[2]!)) name = played[2]!
    else return { name, fixed: true }
  }
  name = name
    .replace(/\((I{1,3}|IV|V|\d)\)/g, '$1') // "Violins (I)"
    .replace(/\s*\([^)]*\)/g, '') // tunings and remarks: "(D. A. G.)", "(basso)"
    .replace(/\b(\d)o\b/g, '$1') // "FLAUTO 1o"
    .replace(/^(1st|2nd|3rd|4th) (.+)$/, (_, n: string, rest: string) => `${rest} ${ORDINALS[n]}`)
    .replace(/^gran cassa\b.*$/i, 'Gran cassa')
    .replace(/(\d),(\d)/g, '$1, $2')
  let key: string | undefined
  const keyed = (found: string) => {
    key ??= KEY_NAMES[found.replace(/\.$/, '').trim()] ?? found.replace(/\.$/, '').trim()
    return ''
  }
  name = name
    // "Clarinet in B♭ 1", "Corno en Re", "Timpani in D, A", "TIMPANI in MI ♮"
    .replace(
      new RegExp(`\\s+(?:in|en) (${KEY})\\.?(?:[\\s.,–-]+${KEY}\\.?)*(?:\\s*♮)?`, 'g'),
      (_, k: string) => ` ${keyed(k)}`,
    )
    // "A Clarinet", "Bb Clarinet 1", "D, A Timpani", "2 A Clarinets"
    .replace(
      new RegExp(`^(\\d+ )?(${KEY})(?:, ${KEY})* (?=[A-Z])`),
      (_, count: string | undefined, k: string) => `${count ?? ''}${keyed(k)}`,
    )
    .replace(/^\d+ (?=\D)/, '') // "2 Oboes"
    .replace(/[.:]+(?=\s|$)/g, '') // "Violino I.", "Basso."
    .replace(/\s+/g, ' ')
    .trim()
  // the timpani's tuning letters: "Timpani F.C", "Timpani A.G"
  if (/^timpani\b/i.test(name)) {
    name = name.replace(new RegExp(`^(timpani)\\b(?! ${NUMBER}$).*$`, 'i'), '$1')
    key = undefined
  }
  return { name, ...(key ? { key } : {}) }
}

/** The standard English part for a cleaned name, with its numbers, or undefined. */
function standard(name: string, voices = false): string | undefined {
  const match = new RegExp(`^(.*?)((?: ${NUMBER}(?:(?:,| e| and| &)? ${NUMBER})*)?)$`).exec(
    name.trim(),
  )!
  const base = match[1]!.toLowerCase()
  const numbers = match[2]!
    .trim()
    .split(/(?:,| e| and| &)? /)
    .filter(Boolean)
  const found = voices && BASS_VOICE.test(base) ? 'Bass' : SYNONYMS.find(([p]) => p.test(base))?.[1]
  if (!found) return undefined
  return numbers.length ? `${found} ${numbers.join(', ')}` : found
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * The track names of one imported score, in track order. A track marked `fixed` (a
 * `trackNames` override the piece's record lists) keeps its name: no rule rewrites it.
 */
export function partNames(
  tracks: readonly { name: string; preset: string; fixed?: boolean }[],
): string[] {
  const cleaned = tracks.map((track) =>
    track.fixed ? { name: track.name, fixed: true } : clean(track.name),
  )
  // a ditto mark repeats the part above: FLAUTO 1o, " 2o
  cleaned.forEach((entry, i) => {
    if (entry.name.startsWith('"') && i > 0)
      entry.name = `${cleaned[i - 1]!.name.replace(new RegExp(` ${NUMBER}$`), '')} ${entry.name.slice(1).trim()}`
  })
  const voices = cleaned.some(({ name }) => VOICE_PARTS.has(standard(name) ?? ''))
  const names = cleaned.map(({ name }) => standard(name, voices) ?? name)

  // a keyboard part's staves: "Piano 1", "Piano 2" (one MusicXML part with two staves)
  const staves: { start: number; length: number; base: string }[] = []
  for (let i = 0; i < tracks.length; i++) {
    const staff = /^(.+) 1$/.exec(cleaned[i]!.name)
    if (!staff || !KEYBOARDS.has(tracks[i]!.preset)) continue
    let length = 1
    while (
      i + length < tracks.length &&
      cleaned[i + length]!.name === `${staff[1]} ${length + 1}` &&
      KEYBOARDS.has(tracks[i + length]!.preset)
    )
      length++
    if (length < 2) continue
    staves.push({ start: i, length, base: standard(staff[1]!) ?? staff[1]! })
    i += length - 1
  }
  const solo = staves.length === 1 && staves[0]!.length === tracks.length
  for (const group of staves) {
    const same = staves.filter((g) => g.base === group.base)
    const instrument = KEYBOARD_PARTS.has(group.base) || !standard(group.base)
    const owner =
      solo || (instrument && staves.length === 1)
        ? ''
        : same.length > 1
          ? `${group.base} ${ROMAN[same.indexOf(group) + 1]} `
          : `${group.base} `
    for (let k = 0; k < group.length; k++) {
      const staff =
        k === 0
          ? 'right hand'
          : k === 1
            ? 'left hand'
            : group.base === 'Organ'
              ? 'pedal'
              : `staff ${k + 1}`
      names[group.start + k] = sentence(owner + staff)
    }
  }

  // a keyboard piece's two staves named one and two
  if (
    tracks.every((track) => KEYBOARDS.has(track.preset)) &&
    cleaned.map(({ name }) => name).join() === 'one,two'
  )
    return ['Right hand', 'Left hand']

  // LilyPond ids of the staves: up/down, rh/lh, upper/lower, treble/bass, dessus/basse
  const treble = cleaned.some(({ name }) => /^treble$/i.test(name))
  cleaned.forEach(({ name }, i) => {
    const lower = name.toLowerCase()
    const up = UPPER.exec(lower)
    const down = LOWER.exec(lower) ?? (treble && lower === 'bass' ? /^(bass)$/.exec(lower) : null)
    const hand = up ? 'Right hand' : down ? 'Left hand' : undefined
    if (!hand) return
    const voice = (up ?? down)![1]?.toUpperCase()
    const n = !voice ? 1 : /^\d$/.test(voice) ? Number(voice) : ROMAN.indexOf(voice)
    names[i] = n > 1 ? `${hand} ${n}` : hand
  })

  // parts of one name: the keys the source gave them when these tell them apart, else I, II, III
  const groups = () => {
    const map = new Map<string, number[]>()
    names.forEach((name, i) => {
      if (!cleaned[i]!.fixed) map.set(name, [...(map.get(name) ?? []), i])
    })
    return [...map.values()].filter((members) => members.length > 1)
  }
  for (const members of groups()) {
    const keys = members.map((i) => cleaned[i]!.key)
    if (keys.some((k) => !k) || new Set(keys).size < keys.length) continue
    for (const i of members) names[i] = `${names[i]} in ${cleaned[i]!.key}`
  }
  for (const members of groups()) {
    if (new RegExp(` ${NUMBER}$`).test(names[members[0]!]!)) continue
    members.forEach((i, n) => (names[i] = `${names[i]} ${ROMAN[n + 1]}`))
  }
  return names.map((name, i) => (cleaned[i]!.fixed ? cleaned[i]!.name : name))
}
