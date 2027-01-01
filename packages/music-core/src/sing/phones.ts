// SPDX-License-Identifier: Apache-2.0
/**
 * The robot singer's sounds (docs/spec/music/singer.md): ARPAbet names, plus the vowels and
 * consonants other languages need. Vowel resonances are an adult man's averages (Peterson and
 * Barney 1952 for English, but EH nearer to Hillenbrand 1995: it has opened since); the
 * consonants' follow Klatt 1980.
 */

export interface Phone {
  /** the first three resonances, Hz */
  f: [number, number, number]
  /** voiced level, a vowel's is 1 */
  v: number
  /** seconds it lasts beside a held vowel; a held one lasts as long as its note */
  d: number
  /** level of breath through the mouth */
  h?: number
  /** noise made at the teeth or lips: centre and width in Hz, level */
  n?: [number, number, number]
  /** a stop: silence (or a voiced hum), then a burst of `n` */
  stop?: 'voiced' | 'breathed'
  /** a nasal or an l: wider, damped resonances */
  damped?: true
  /** a vowel sung through the nose too */
  nasal?: true
}

const vowel = (f1: number, f2: number, f3: number): Phone => ({ f: [f1, f2, f3], v: 1, d: 0.09 })
const VOWELS = {
  IY: vowel(270, 2290, 3010),
  IH: vowel(390, 1990, 2550),
  EH: vowel(580, 1770, 2500),
  AE: vowel(660, 1720, 2410),
  AA: vowel(730, 1090, 2440),
  AO: vowel(570, 840, 2410),
  UH: vowel(440, 1020, 2240),
  UW: vowel(300, 870, 2240),
  AH: vowel(640, 1190, 2390),
  ER: vowel(490, 1350, 1690),
  /** a schwa */
  AX: vowel(500, 1450, 2450),
  /** the open a, closed e and closed o of Spanish, Italian, Chinese… */
  A: vowel(750, 1300, 2500),
  E: vowel(420, 2050, 2600),
  O: vowel(450, 850, 2400),
  /** ü, ö; Korean and Japanese unrounded u */
  UE: vowel(270, 1850, 2200),
  OE: vowel(400, 1550, 2250),
  EU: vowel(330, 1350, 2350),
  /** Chinese e (gē), and i after z c s, after zh ch sh */
  EE: vowel(530, 1190, 2480),
  IZ: vowel(340, 1400, 2650),
  IR: vowel(350, 1650, 2150),
}
const CONSONANTS = {
  M: { f: [270, 1000, 2200], v: 0.5, d: 0.08, damped: true },
  N: { f: [270, 1550, 2500], v: 0.5, d: 0.085, damped: true },
  NG: { f: [270, 1950, 2700], v: 0.5, d: 0.12, damped: true },
  L: { f: [350, 1150, 2800], v: 0.6, d: 0.075, damped: true },
  /** an l that no vowel follows */
  DARK: { f: [450, 850, 2700], v: 0.6, d: 0.075, damped: true },
  R: { f: [340, 1150, 1600], v: 0.65, d: 0.08 },
  /** one tap of the tongue */
  DX: { f: [330, 1600, 2500], v: 0.25, d: 0.03 },
  W: { f: [290, 620, 2200], v: 0.65, d: 0.075 },
  Y: { f: [270, 2250, 3000], v: 0.65, d: 0.07 },
  /** the glide of Chinese yue, yuan, yong */
  YU: { f: [270, 1900, 2250], v: 0.65, d: 0.07 },
  HH: { f: [500, 1500, 2500], v: 0, d: 0.09, h: 0.35, n: [1400, 1200, 0.1] },
  /** German ach */
  KH: { f: [450, 1100, 2300], v: 0, d: 0.1, h: 0.12, n: [1500, 700, 0.22] },
  F: { f: [340, 1000, 2100], v: 0, d: 0.1, n: [4500, 9000, 0.07] },
  V: { f: [300, 1000, 2100], v: 0.4, d: 0.07, n: [4500, 9000, 0.03] },
  TH: { f: [320, 1400, 2550], v: 0, d: 0.1, n: [6800, 5000, 0.09] },
  DH: { f: [300, 1400, 2550], v: 0.4, d: 0.055, n: [6800, 5000, 0.03] },
  S: { f: [320, 1600, 2550], v: 0, d: 0.11, n: [7000, 2600, 0.24] },
  Z: { f: [290, 1600, 2550], v: 0.3, d: 0.08, n: [7000, 2600, 0.12] },
  SH: { f: [320, 1750, 2500], v: 0, d: 0.11, n: [3100, 1300, 0.28] },
  ZH: { f: [290, 1750, 2500], v: 0.3, d: 0.075, n: [3100, 1300, 0.13] },
  /** Chinese x, German ich */
  X: { f: [300, 2100, 2900], v: 0, d: 0.11, n: [5200, 2600, 0.24] },
  P: { f: [250, 750, 2100], v: 0, d: 0.105, n: [900, 1200, 0.16], stop: 'breathed' },
  B: { f: [220, 750, 2100], v: 0.12, d: 0.07, n: [700, 900, 0.12], stop: 'voiced' },
  T: { f: [300, 1750, 2700], v: 0, d: 0.105, n: [5200, 3000, 0.26], stop: 'breathed' },
  D: { f: [250, 1750, 2700], v: 0.12, d: 0.065, n: [4500, 2800, 0.18], stop: 'voiced' },
  K: { f: [300, 1950, 2350], v: 0, d: 0.11, n: [2100, 900, 0.28], stop: 'breathed' },
  G: { f: [250, 1950, 2350], v: 0.12, d: 0.07, n: [2000, 900, 0.2], stop: 'voiced' },
} satisfies Record<string, Phone>

type PlainVowel = keyof typeof VOWELS
/** a vowel by name; `*` after it: nasal, as in French "an" */
export type VowelName = PlainVowel | `${PlainVowel}*`
/** a sound by name; `~` before a vowel: the end of a diphthong, which the voice slides to */
export type PhoneName = VowelName | keyof typeof CONSONANTS | `~${PlainVowel}`

/** An adult woman's averages (Peterson and Barney 1952, EH as above), Hz. */
const WOMEN: Partial<Record<PlainVowel, Phone['f']>> = {
  IY: [310, 2790, 3310],
  IH: [430, 2480, 3070],
  EH: [700, 2100, 2950],
  AE: [860, 2050, 2850],
  AA: [850, 1220, 2810],
  AO: [590, 920, 2710],
  UH: [470, 1160, 2680],
  UW: [370, 950, 2670],
  AH: [760, 1400, 2780],
  ER: [500, 1640, 1960],
}
/** hers over his in the mean of those ten vowels, for every other sound */
const HER_RATIO = [1.138, 1.174, 1.167] as const
const HER_NOISE = 1.1

const PHONES: Record<string, Phone> = { ...VOWELS, ...CONSONANTS }
/** seconds a diphthong takes to slide to its end */
const SLIDE = 0.14

const plainName = (name: string) => name.replace(/[~*]/g, '')
export const isVowelPhone = (name: string): name is VowelName =>
  name[0] !== '~' && Object.hasOwn(VOWELS, plainName(name))
export function phoneOf(name: PhoneName): Phone {
  const phone = PHONES[plainName(name)]!
  if (name[0] === '~') return { ...phone, d: SLIDE }
  return name.endsWith('*') ? { ...phone, nasal: true } : phone
}

/** The same sound from a woman's mouth. */
export function herPhoneOf(name: PhoneName): Phone {
  const phone = phoneOf(name)
  const [f1, f2, f3] = phone.f
  const [r1, r2, r3] = HER_RATIO
  const f = WOMEN[plainName(name) as PlainVowel] ?? [f1 * r1, f2 * r2, f3 * r3]
  if (!phone.n) return { ...phone, f }
  const [centre, width, level] = phone.n
  return { ...phone, f, n: [centre * HER_NOISE, width, level] }
}

/** Seconds each phone lasts beside a held vowel; a stop and the hiss after it (ch, ts) share one. */
export const phoneSeconds = (phones: PhoneName[]): number[] =>
  phones.map((name, i) => {
    const phone = phoneOf(name)
    const hiss = (p: PhoneName | undefined) => !!p && !!phoneOf(p).n && !phoneOf(p).stop
    if (phone.stop) return hiss(phones[i + 1]) ? 0.06 : phone.d
    // Chinese ch, q and c hiss twice as long as zh, j and z
    const stop = i > 0 && hiss(name) && phoneOf(phones[i - 1]!).stop
    return stop ? phone.d * (stop === 'breathed' ? 1 : 0.55) : phone.d
  })

/** the consonants a syllable without a vowel is held on ("mm", ん) */
const HUMS = ['M', 'N', 'NG'] as const
type Hum = (typeof HUMS)[number]

/** A sung syllable: the sounds before the held vowel, the vowel, the sounds after it. */
export interface Syllable {
  on: PhoneName[]
  held: VowelName | Hum
  off: PhoneName[]
}

/** The phones of "AY N T" and the like. */
export const phonesOf = (text: string): PhoneName[] =>
  text ? (text.split(' ') as PhoneName[]) : []

/**
 * Phones as a syllable, holding vowel number `held` of them (the first by default); without a
 * vowel a last m, n or ng is held ("mm", ん), else a schwa after them ("sh"). Undefined without phones.
 */
export function syllableOf(phones: PhoneName[], held = 0): Syllable | undefined {
  const vowels = phones.flatMap((p, i) => (isVowelPhone(p) ? [i] : []))
  const at = vowels[Math.min(held, vowels.length - 1)]
  if (at === undefined) {
    const hum = HUMS.find((p) => p === phones.at(-1))
    if (hum) return { on: phones.slice(0, -1), held: hum, off: [] }
    return phones.length ? { on: phones, held: 'AX', off: [] } : undefined
  }
  return { on: phones.slice(0, at), held: phones[at] as VowelName, off: phones.slice(at + 1) }
}
