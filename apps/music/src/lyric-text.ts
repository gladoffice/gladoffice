// SPDX-License-Identifier: Apache-2.0
/**
 * The text each lyric syllable is drawn with (docs/spec/music/score-model.md, Right-to-left
 * lyrics): time runs left to right, but a Hebrew, Arabic or Persian syllable reads right to
 * left, gets no hyphen, and an Arabic-script word split over notes keeps its joined letters
 * through tatweels added here, never stored.
 */

export const TATWEEL = '\u{640}'
const RTL_LETTER =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u
const ARABIC_LETTER = /^(?=\p{L})\p{Script=Arabic}$/u
/** Arabic-script letters that join only the letter before them (Unicode Joining_Type R). */
const RIGHT_JOINING =
  /[\u{622}-\u{625}\u{627}\u{629}\u{62F}-\u{632}\u{648}\u{671}-\u{673}\u{675}-\u{677}\u{688}-\u{699}\u{6C0}\u{6C3}-\u{6CB}\u{6CD}\u{6CF}\u{6D2}\u{6D3}\u{6D5}\u{6EE}\u{6EF}\u{759}-\u{75B}\u{76B}\u{76C}\u{771}\u{773}\u{774}\u{778}\u{779}\u{870}-\u{882}\u{8AA}-\u{8AC}\u{8AE}\u{8B1}\u{8B2}\u{8B9}]/u
/** Arabic-script letters that join neither side (Joining_Type U). */
const NON_JOINING = /[\u{621}\u{674}]/u

/** Whether the text's first strong letter is right to left (digits and signs are weak). */
export function isRtlText(text: string): boolean {
  // the tatweel is a letter of the Common script: it says nothing about direction
  const first = /[^\P{L}\u{640}]/u.exec(text)?.[0]
  return !!first && RTL_LETTER.test(first)
}

/** The last and first letters, past combining marks (vowel signs, shadda). */
const lastLetter = (text: string) => [...text.replace(/\p{M}+$/u, '')].at(-1) ?? ''
const firstLetter = (text: string) => [...text].find((c) => !/\p{M}/u.test(c)) ?? ''
/** Joins the letter after it: a dual-joining Arabic-script letter, or a typed tatweel. */
const joinsNext = (c: string) =>
  c === TATWEEL || (ARABIC_LETTER.test(c) && !RIGHT_JOINING.test(c) && !NON_JOINING.test(c))
/** Joins the letter before it: any Arabic-script letter but a non-joining one. */
const joinsPrevious = (c: string) =>
  c === TATWEEL || (ARABIC_LETTER.test(c) && !NON_JOINING.test(c))

export interface LyricSyllable {
  text: string
  syllabic?: 'begin' | 'middle' | 'end'
}
export interface DrawnSyllable {
  /** the text to draw, with joining tatweels */
  text: string
  /** drawn right to left */
  rtl: boolean
  /** a hyphen follows it */
  hyphen: boolean
}

/**
 * A verse's syllables on one line, in time order, as drawn. A continued word at the line's
 * end (no syllable after it) or a word's end at its start (none before) joins on its own
 * side only.
 */
export function drawnSyllables(syllables: readonly LyricSyllable[]): DrawnSyllable[] {
  const continues = (s: LyricSyllable | undefined) =>
    s?.syllabic === 'begin' || s?.syllabic === 'middle'
  return syllables.map((syllable, i) => {
    const before = syllables[i - 1]
    const after = syllables[i + 1]
    const rtl = isRtlText(syllable.text)
    let text = syllable.text
    const first = firstLetter(text)
    const last = lastLetter(text)
    // joined to the syllable before: it continued into this one and its last letter joins on
    const joinedBefore =
      i === 0
        ? (syllable.syllabic === 'middle' || syllable.syllabic === 'end') &&
          ARABIC_LETTER.test(first) &&
          joinsPrevious(first)
        : continues(before) &&
          ARABIC_LETTER.test(first) &&
          joinsPrevious(first) &&
          joinsNext(lastLetter(before!.text))
    const joinedAfter =
      continues(syllable) &&
      ARABIC_LETTER.test(last) &&
      joinsNext(last) &&
      // the next syllable's first letter joins back (a typed tatweel does too)
      (!after || joinsPrevious(firstLetter(after.text)))
    if (joinedBefore && first !== TATWEEL) text = TATWEEL + text
    if (joinedAfter && last !== TATWEEL) text += TATWEEL
    return { text, rtl, hyphen: continues(syllable) && !rtl }
  })
}

/**
 * Decides every syllable's drawn text over one voice's whole verses, in score order, so a
 * word split across a system break joins as it reads (a syllable after one that cannot
 * join forward gets no tatweel). The layout settles them onto the voice's own events
 * (`lyricShown`, by verse) before the systems are drawn, so a system's data, and its key,
 * change when a syllable on another line changes its joining.
 */
export function settleLyrics(voice: readonly Lyrical[]): void {
  for (const n of voice) delete n.lyricShown
  const verses = new Set(voice.flatMap((n) => (n.lyric ?? []).map((l) => l.verse ?? 1)))
  for (const verse of verses) {
    const sung = voice.flatMap((n) => {
      const lyric = n.lyric?.find((l) => (l.verse ?? 1) === verse)
      return lyric ? [{ n, lyric }] : []
    })
    drawnSyllables(sung.map((s) => s.lyric)).forEach((shown, i) => {
      const { n } = sung[i]!
      n.lyricShown = { ...n.lyricShown, [verse]: shown }
    })
  }
}

/**
 * One voice's syllables of a verse on a line, as drawn: as the layout settled them over the
 * whole verse when it did (`settled`), else from the line itself.
 */
export function shownSyllables(
  syllables: readonly { lyric: LyricSyllable; settled?: DrawnSyllable | undefined }[],
): DrawnSyllable[] {
  return drawnSyllables(syllables.map((s) => s.lyric)).map((own, i) => syllables[i]!.settled ?? own)
}

/** The lyrics' font size (VexFlow's points, as drawn: `12pt serif`). */
export const LYRIC_SIZE = 12
/** The least space between two syllables of a verse, and around a hyphen, in px. */
export const SYLLABLE_GAP = 8
const HYPHEN_PAD = 3

let measuring: { measureText(text: string): { width: number }; font: string } | null | undefined
const widths = new Map<string, number>()
/**
 * A lyric's drawn width: measured where the score is drawn, estimated without a canvas.
 * Measured once per text (the font is fixed); the cache starts over past a few thousand.
 */
export function lyricWidth(text: string): number {
  let width = widths.get(text)
  if (width !== undefined) return width
  measuring ??=
    typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  if (measuring) {
    measuring.font = `${LYRIC_SIZE}pt serif`
    width = measuring.measureText(text).width
  } else width = text.length * LYRIC_SIZE * 0.75
  if (widths.size >= 4096) widths.clear()
  widths.set(text, width)
  return width
}

export interface Lyrical {
  lyric?: readonly (LyricSyllable & { verse?: number })[]
  /** the drawn syllable of each verse, settled over the whole verse (`settleLyrics`) */
  lyricShown?: Record<number, DrawnSyllable>
}
/**
 * The room each sung note's syllables need left and right of its centre, widest verse
 * first, a hyphen after it included, half a gap each side (docs/spec/music/score-model.md,
 * Lyrics on the score): spacing from these keeps a verse's syllables apart.
 */
export function lyricRoom(notes: readonly Lyrical[]): { left: number; right: number }[] {
  const room = notes.map(() => ({ left: 0, right: 0 }))
  const verses = new Set(notes.flatMap((n) => (n.lyric ?? []).map((l) => l.verse ?? 1)))
  for (const verse of verses) {
    const sung = notes.flatMap((n, i) => {
      const lyric = n.lyric?.find((l) => (l.verse ?? 1) === verse)
      return lyric ? [{ i, lyric, settled: n.lyricShown?.[verse] }] : []
    })
    const shown = shownSyllables(sung)
    sung.forEach(({ i }, k) => {
      const half = lyricWidth(shown[k]!.text) / 2 + SYLLABLE_GAP / 2
      const dash = shown[k]!.hyphen ? lyricWidth('-') + 2 * HYPHEN_PAD : 0
      room[i]!.left = Math.max(room[i]!.left, half)
      room[i]!.right = Math.max(room[i]!.right, half + dash)
    })
  }
  return room
}
