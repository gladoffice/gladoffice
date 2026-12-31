// SPDX-License-Identifier: Apache-2.0
/**
 * Words in Latin letters whose spelling says how they sound (docs/spec/music/singer.md, Spelling
 * rules): rules from spelling to phones, tried in order at each place, then the letters' plain
 * values. A word is read whole, with a hyphen where its next note begins.
 */
import { isVowelPhone, phonesOf, type PhoneName } from './phones'

/**
 * A spelling is a regular expression with four signs of its own: `V` in a class is every vowel
 * letter, `_` a hyphen or nothing, `%` an edge of a syllable, `~` "no vowel, n or m follows". A
 * vowel with `*` is nasal.
 */
type Rules = [spelling: string, phones: string][]

const VOWEL_LETTERS = 'aàáâãäæeèéêëəiìíîïoòóôõöœuùúûüyÿ'
const compile = (spelling: string) =>
  spelling
    .replaceAll('~', '(?!_[Vnm])')
    .replaceAll('%', "(?:(?<![^'-])|(?![^'-]))")
    .replaceAll('_', '-?')
    .replaceAll('V', VOWEL_LETTERS)

const PLAIN: Record<string, string> = {
  a: 'A',
  b: 'B',
  c: 'K',
  d: 'D',
  e: 'E',
  f: 'F',
  g: 'G',
  h: 'HH',
  i: 'IY',
  j: 'ZH',
  k: 'K',
  l: 'L',
  m: 'M',
  n: 'N',
  o: 'O',
  p: 'P',
  q: 'K',
  r: 'DX',
  s: 'S',
  t: 'T',
  u: 'UW',
  v: 'V',
  w: 'W',
  x: 'K S',
  y: 'Y',
  z: 'Z',
  ß: 'S',
  æ: 'E',
  œ: 'E',
  ə: 'AX',
}

/** a doubled consonant is one sound */
const DOUBLED: Rules = [...'bdfglmnprt'].map((c) => [`${c}_${c}`, PLAIN[c]!])
/** n before k and g */
const VELAR_N: Rules = [['n(?=_(?:[kq]|[cg](?![eiéèêíì])))', 'NG']]

/** German: two consonants follow, which makes a vowel short */
const CLOSED = "(?=[^V'-]{2}|[^V'-]+-[^V'-]|-ck)"

const LATIN: Rules = [
  ["gli(?=[aeou])|gli(?=')", 'L Y'],
  ['gli', 'L Y IY'],
  ['g_n', 'N Y'],
  ['sci(?=[aàoòuùeè])|sc(?=[eièé])', 'SH'],
  ["(?:c_)?(?:ci(?=[aàoòuùeè])|c(?=_'?[eièéì]))", 'T SH'],
  ['(?:g_)?(?:gi(?=[aàoòuùeè])|g(?=_[eièéì]))', 'D ZH'],
  ['(?:c_)?ch', 'K'],
  ['(?:g_)?gh', 'G'],
  ['qu', 'K W'],
  ['z_z|z', 'T S'],
  ['r_r', 'DX DX'],
  ['h', ''],
  ...VELAR_N,
]

const LANGUAGES: Record<string, Rules> = {
  es: [
    ['ch', 'T SH'],
    ['l_l', 'Y'],
    ['r_r|^r|(?<=[nls]-)r', 'DX DX'],
    ['qu(?=[eiéí])', 'K'],
    ['gu(?=[eiéí])', 'G'],
    ['gü', 'G W'],
    ['c(?=[eiéí])|z', 'S'],
    ['j|g(?=[eiéí])|(?<=^mé_)x', 'HH'],
    ['ñ', 'N Y'],
    ['v', 'B'],
    ['y%', 'IY'],
    ['h', ''],
    ...VELAR_N,
  ],
  it: [
    ['^z|(?<=^me)z_z', 'D Z'],
    ['(?<=[V]_)(?<!^c[ao]_)s(?=_[V])|s(?=[bdgvmnlr])', 'Z'],
    ['gui', 'G W IY'],
    ['ui', 'UW ~IH'],
    ...LATIN,
  ],
  la: [
    ['ae|oe', 'E'],
    ['ti(?=_[aeou])', 'T S Y'],
    ['ph', 'F'],
    ['th', 'T'],
    ['y', 'IY'],
    ['j', 'Y'],
    ...LATIN,
  ],
  fr: [
    // words that keep to themselves
    ["(?<=^[ldmtsc])es$|(?<=^|')et$", 'E'],
    ["(?<=^|')est?(?=$|-ce)", 'EH'],
    ['(?<=^d)e(?=s-s[ou])', 'AX'],
    ["(?<=^|')eu[st]?$", 'UE'],
    ['(?<=^f)e(?=m_m)', 'A'],
    ['(?<=^m)on(?=_sieu)', 'AX'],
    ['(?<=sieu)rs?$', ''],
    ['(?<=^fi)ls$|(?<=^our|^mar|^hé_la|^sen|^ly|^ja_di|^o|^bi)s$|(?<=^[sd]i)x$', 'S'],
    ['(?<=^se)pt$|(?<=^hui|^ne|^brû)t$', 'T'],
    ['(?<=^su)d$', 'D'],
    ['(?<=^com|^ba)p(?=_t)', ''],
    // n and m after a vowel make it nasal
    ['^en(?=_nui)|^em(?=_m)', 'AA*'],
    ['oin~', 'W AE*'],
    ['(?<=v|^t|[bnsu]_t)ient$|[iy]en(?![ct])~', 'Y AE*'],
    ['(?<=é_)en~|(?:ai|ei|i|y)[nm]~', 'AE*'],
    ['(?<!f)um$', 'AO M'],
    ['u[nm]~', 'OE*'],
    ['o[nm]~', 'AO*'],
    ['a[nm]~', 'AA*'],
    // -ent is a silent ending of verbs, and a sound in other words
    ['aient$', 'EH'],
    ["(?<=(?:^|')[^V'-]*)ents?$", 'AA*'],
    ['(?<!^ai_|dor_|for_|fer_|char_|nom_|pri_|ani_)ments?$', 'M AA*'],
    [
      '(?<=sou_v|cou_v|con_t|ré_s|pré_s|ab_s|ar_g|ur_g|a_g|ser_p|no_c|ré_c|ac_c|pa_r|ta_l|or_r|i_|lé_r|fé_r)ents?$',
      'AA*',
    ],
    ["(?<=(?:^|-|')(?:[qg]u|[^V'-])*)e(?:s|nt)?$", 'AX'],
    ['e(?:s|nt)?$', ''],
    ['e[nm]~', 'AA*'],
    // il, ill
    ['ail(?:_l|(?=s?$))', 'A Y'],
    ['(?:eu|ue|œ|oe)il(?:_l)?', 'OE Y'],
    ['eil(?:_l|(?=s?$))', 'EH Y'],
    ['ouil_l', 'UW Y'],
    ['(?<!^|^v|^m|qu)il_l', 'IY Y'],
    // vowels of several letters
    ['e?au', 'O'],
    ['œu|oeu|eu|œ', 'OE'],
    ['o[uùû]', 'UW'],
    ['oy(?=_[V])', 'W A Y'],
    ['ay(?=_[V])', 'EH Y'],
    ['uy(?=_[V])', 'W IY Y'],
    ['(?<=^p)ay', 'E IY'],
    ['o[iîy]', 'W A'],
    ["(?<=(?:^|')j|r)(?<!^vr)ai$", 'E'],
    ['a[iîy]|e[iîy]|è|ê|ë', 'EH'],
    ['u(?=[iî])', 'W'],
    // e
    ["(?<=(?:^|')(?:[qg]u|[^V'-])*i?|^hi_v|^en_f|^a_m)ers?$", 'EH DX'],
    ['ers?$|ez(?![^-])|(?<=pi)eds?$|(?<=^cl)ef$', 'E'],
    ['ets?$|e(?=_x)', 'EH'],
    ['e(?=-)', 'AX'],
    ['e', 'EH'],
    // o is closed at the end of a word and before z
    ['ô|o(?=_s_[V])|o(?=[stpdx]*$)|o(?=_tion)', 'O'],
    ['o', 'AO'],
    ['[uûü]', 'UE'],
    ['y(?!_[V])', 'IY'],
    // consonants
    ['ch(?=r|œ|oeu)', 'K'],
    ['ch|sh', 'SH'],
    ['ph', 'F'],
    ['th', 'T'],
    ['g_n', 'N Y'],
    ['ge(?=[aoâô])|g(?=_[eéèêiîy])', 'ZH'],
    ['(?<=ai_)gu(?=i)', 'G W'],
    ['gu(?=_[eéèêiîy])', 'G'],
    ['c_c(?=[eéèiy])', 'K S'],
    ["s_c(?=[eéèêiîy])|ç|c(?=_[eéèêiîy]|')|s_s", 'S'],
    ['c_(?:c|qu?|k)|qu', 'K'],
    ['(?<=an)cs?$', ''],
    ['(?<=^e_)x(?=_[V])', 'G Z'],
    ['x(?=_c[eéi])', 'K'],
    ['x(?=i_è)|(?<=[V]_)s(?=_[V])', 'Z'],
    ['(?<!s_)t(?=i_(?:on|el|eu[xs]|en(?:_c|t)))', 'S'],
    ['(?<=re|a)ct$', 'K T'],
    ['m(?=_n)|(?<=n)g(?=-[^V])|[tdsxzpg]+$|b$|h', ''],
    ...DOUBLED,
  ],
  /** as in Brazil */
  pt: [
    ['(?<=^m)ui(?=_t)', 'UW* ~IH'],
    ['ão|am$', 'AH* ~UH'],
    ['ãe', 'AH* ~IH'],
    ['õe', 'O* ~IH'],
    ['[eéê](?:m$|n(?=s$))', 'E* ~IH'],
    ['ã|[aáâ][nm](?!h)~', 'AH*'],
    ['[eéê][nm](?!h)~', 'E*'],
    ['[ií][nm](?!h)~', 'IY*'],
    ['õ|[oóô][nm](?!h)~', 'O*'],
    ['[uú][nm](?!h)~', 'UW*'],
    ['nh', 'N Y'],
    ['lh', 'L Y'],
    ['ch', 'SH'],
    ['qu(?=[eiéêí])', 'K'],
    ['qu', 'K W'],
    ['gu(?=[eiéêí])', 'G'],
    // open vowels no accent marks
    ['é|e(?=l%)|e(?=_l[ao]s?$)|e(?=_r(?:as?|o)$)|e(?=r_ra|s_tas?$)', 'EH'],
    ['ó|o(?=l%)|(?<!r_r)o(?=z$)|o(?=_[rs]as?$)|o(?=r_t[ae]s?$)|o(?=_v[ae][ms]?$)', 'AO'],
    ['iu', 'IY ~UH'],
    ['ui', 'UW ~IH'],
    // the weak ends of words
    ['te(?=s?$)', 'T SH IY'],
    ['de(?=s?$)', 'D ZH IY'],
    ['e(?=s?$)', 'IY'],
    ['o(?=s?$)', 'UW'],
    ['t(?=[ií])', 'T SH'],
    ['d(?=[ií])', 'D ZH'],
    ['l(?!_[Vhl])', '~UH'],
    ['r_r|^r|(?<=[nls]-)r', 'HH'],
    ['(?<=^e_)x(?=_[V])|(?<=[V]_)s(?=_[V])|s(?=_[bdgvmnlr])', 'Z'],
    ['(?<=^pró_|^má_|^trou_)x|x(?=_[pt])', 'S'],
    ['(?<=^tá_)x', 'K S'],
    ['[sx]_c(?=[eiéêí])|c(?=[eiéêí])|ç|s_s|z$', 'S'],
    ['x', 'SH'],
    ['g(?=[eiéêí])', 'ZH'],
    ['h', ''],
    ...DOUBLED,
  ],
  de: [
    ['tsch', 'T SH'],
    ['sch', 'SH'],
    ['(?<=[aeou])ch_s', 'K S'],
    ['^ch(?=[raol])', 'K'],
    ['(?<=[aou]_)ch', 'KH'],
    ['(?<=-[^V-]*)ig%', 'IH X'],
    ['ch', 'X'],
    ['ei|ai|ey|ay', 'A ~IH'],
    ['eu|äu', 'AO ~IH'],
    ['au', 'A ~UH'],
    // long: before h, doubled, and in a few short words
    ['ieh?(?![V])|ih(?![V])|i(?=r$)|(?<=^g)i(?=b)', 'IY'],
    ['aa|ah(?![V])', 'A'],
    ['ee|eh(?![V])|e(?=r_d)', 'E'],
    ['oo|oh(?![V])', 'O'],
    ['uh(?![V])|u(?=ch%)', 'UW'],
    ['äh?(?![V])|ä', 'EH'],
    ['öh(?![V])|ö', 'OE'],
    ['üh(?![V])|ü|y', 'UE'],
    // the weak e of be-, ge- and of endings
    ['(?<=^[bg])e(?=-(?![bght]en$))', 'AX'],
    ['(?<=-[^V-]*)er(?=[nst]{0,2}%)', 'AH'],
    ['(?<=-[^V-]*)e(?=[nlrmst]{0,2}%)(?!-[^Vr-]*e)', 'AX'],
    // short: before two consonants, and in a few short words
    [`e${CLOSED}|e(?=r-)|^e(?=s$)|(?<=^d)e(?=s$)`, 'EH'],
    [`i${CLOSED}|i(?=[^V'-]%|-g|-s?ch)`, 'IH'],
    [`o${CLOSED}|(?<=^v)o(?=[nm]$)|^o(?=b$)`, 'AO'],
    [`u${CLOSED}|u(?=m$)`, 'UH'],
    ['(?<=.-)st(?=e[nrms]?$)', 'S T'],
    ['%st', 'SH T'],
    ['%sp', 'SH P'],
    ['s_s|ß', 'S'],
    ['s(?=[Və])', 'Z'],
    ['t_z|z', 'T S'],
    ['w', 'V'],
    ['v', 'F'],
    ['j', 'Y'],
    ['qu', 'K V'],
    ['c_k|k_k', 'K'],
    ['ph', 'F'],
    ['th|dt', 'T'],
    ['n(?=_k)|ng', 'NG'],
    ['(?<!^[aue]i?)n-g(?=e)', 'NG'],
    ['b(?=[st]{0,2}%)', 'P'],
    ['d(?=s?%)', 'T'],
    ['g(?=[st]{0,2}%)', 'K'],
    ['(?<=[V])-h(?=e(?:[nrt]|st)?$)', ''],
    ['r_r', 'R'],
    ['r(?![V])', '~AH'],
    ['r', 'R'],
  ],
  id: [
    ['ng', 'NG'],
    ['ny', 'N Y'],
    ['sy', 'SH'],
    ['kh', 'KH'],
    ['c', 'T SH'],
    ['j', 'D ZH'],
  ],
}
LANGUAGES.ms = LANGUAGES.id!
/** Latin letters of any other language, and Japanese in Latin letters */
const OTHER: Rules = [
  ['sh', 'SH'],
  ['ch', 'T SH'],
  ['ts', 'T S'],
  ['j', 'D ZH'],
  ['ng', 'NG'],
  ['y%', 'IY'],
]

const compiled = new Map<Rules, RegExp>()
function matcher(rules: Rules): RegExp {
  let regex = compiled.get(rules)
  if (!regex)
    compiled.set(rules, (regex = new RegExp(rules.map(([s]) => `(${compile(s)})`).join('|'), 'yu')))
  return regex
}

/** i and u beside another vowel glide (pia-no, lau-da); a doubled sound is one. */
export function joined(phones: PhoneName[]): PhoneName[] {
  const out: PhoneName[] = []
  phones.forEach((p, i) => {
    const last = out.at(-1)
    const next = phones[i + 1] ?? ''
    const high = p === 'IY' || p === 'UW'
    const ends = (p === 'Y' || p === 'W') && !isVowelPhone(next)
    if (p === last && p !== 'DX') return
    if ((high || ends) && last && isVowelPhone(last))
      out.push(p === 'IY' || p === 'Y' ? '~IH' : '~UH')
    else if (high && isVowelPhone(next) && next !== p) out.push(p === 'IY' ? 'Y' : 'W')
    else out.push(p)
  })
  return out
}

interface Sound {
  /** a phone, or a vowel with `*` */
  name: string
  note: number
}

const NASAL_BEFORE: Record<string, PhoneName> = { P: 'M', B: 'M', M: 'M', T: 'N', D: 'N', N: 'N' }
/** The voice has no nasal vowels: the plain vowel, then the m, n or ng its next sound asks for. */
function withoutNasalVowels(sounds: Sound[]): Sound[] {
  let nasal = false
  return sounds.flatMap((sound, i) => {
    nasal ||= sound.name.endsWith('*')
    const plain = { ...sound, name: sound.name.replace('*', '') }
    const next = sounds[i + 1]?.name ?? ''
    if (!nasal || next[0] === '~') return [plain]
    nasal = false
    return [plain, { name: NASAL_BEFORE[next] ?? 'NG', note: sound.note }]
  })
}

/** French words whose silent end is heard before a vowel: les en-fants, un a-mi, c'est elle */
const LIAISONS: [RegExp, PhoneName][] = [
  [/^(?:[ldmtsc]es|[nv]o[su]s?|ils|elles|dans|sans|chez|très|deux|trois|aux|plus)$/, 'Z'],
  [/(?:^|')(?:un|on|en|[mts]on|bien|rien)$/, 'N'],
  [/(?:^|')(?:est|sont|petit|grand|quand|tout)$/, 'T'],
]
const STARTS_WITH_VOWEL =
  /^(?!oui|onz)(?:[aàâeéèêiîoôuœy]|h(?:[eiuy]|om|on_?n|ab|ar_?m)(?<!hé_ros))/

const clean = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[\s\u203F-]+/g, ' ')
    .replace(/[^\p{L}\p{M}' ]/gu, '')
    .trim()

/**
 * The phones of a word's notes in Latin letters; a note may carry several words ("che il").
 * `inner`: the first text goes on with a word. `next` is the text after these.
 */
export function spelledPhones(
  texts: string[],
  lang: string,
  inner = false,
  next = '',
): PhoneName[][] {
  const rules = LANGUAGES[lang] ?? OTHER
  const regex = matcher(rules)
  const words = `${inner ? '-' : ''}${texts.map(clean).join('-')}`.split(' ')
  const sounds: Sound[] = []
  let note = inner ? -1 : 0
  words.forEach((word, w) => {
    for (let i = 0; i < word.length;) {
      regex.lastIndex = i
      const match = regex.exec(word)
      const spelling = match?.[0] ?? word[i]!
      const names = (
        match
          ? rules[match.slice(1).findIndex((g) => g !== undefined)]![1]
          : (PLAIN[spelling.normalize('NFD')[0]!] ?? '')
      ).split(' ')
      const end = note + spelling.split('-').length - 1
      // a spelling over two notes: up to its vowel it belongs to the first, the rest to the second
      const vowel = names.map((n) => isVowelPhone(n.replace('*', ''))).lastIndexOf(true)
      names.forEach((name, n) => {
        if (name) sounds.push({ name, note: n <= vowel ? note : end })
      })
      note = end
      i += spelling.length
    }
    if (lang !== 'fr') return
    const after = words[w + 1]
    if (!STARTS_WITH_VOWEL.test(after ?? clean(next))) return
    const liaison = LIAISONS.find(([ending]) => ending.test(word))
    if (liaison) sounds.push({ name: liaison[1], note })
    else if (after !== undefined && sounds.at(-1)?.name === 'AX') sounds.pop()
  })
  const plain = withoutNasalVowels(sounds)
  return texts.map((_, i) =>
    joined(phonesOf(plain.flatMap((s) => (s.note === i ? [s.name] : [])).join(' '))),
  )
}
