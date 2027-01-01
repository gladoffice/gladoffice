// SPDX-License-Identifier: Apache-2.0
/**
 * Words in Latin letters whose spelling says how they sound (docs/spec/music/singer.md, Spelling
 * rules): rules from spelling to phones, tried in order at each place, then the letters' plain
 * values. A word is read whole, with a hyphen where its next note begins.
 */
import { dataOf } from '../synth/data'
import { isVowelPhone, phonesOf, type PhoneName } from './phones'

/**
 * A spelling is a regular expression with four signs of its own: `V` in a class is every vowel
 * letter, `_` a hyphen or nothing, `%` an edge of a syllable, `~` "no vowel, n or m follows". A
 * vowel with `*` is nasal.
 */
type Rules = [spelling: string, phones: string][]
/** stands between two vowels of a note that do not glide into each other */
const APART = '.'

const VOWEL_LETTERS = 'aàáâãäæåąăeèéêëěęəiìíîïıoòóôõöœøơuùúûüůưyÿý'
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

/** An accent or diaeresis parts a vowel from the one beside it: día, país, haïr. */
const HIATUS: Rules = [
  ['[íï](?=[V])|(?<=[V]h?)[íï]', `${APART} IY ${APART}`],
  ['ú(?=[V])|(?<=[V]h?)ú', `${APART} UW ${APART}`],
]

/** German: two consonants follow, which makes a vowel short */
const CLOSED = "(?=[^V'-]{2}|[^V'-]+-[^V'-]|-ck)"

/**
 * French: what stands before an -ent that sounds, as nouns and adjectives have it. A verb's é turns
 * to è before its silent ending, so é and one consonant are never a verb's.
 */
const SOUNDED_ENT = [
  'é_(?:[cdnrst]|(?:lo_)?qu)', // décent, précédent, cohérent, présent, compétent, fréquent
  '(?<!dé_c|gu|^v)i_d|(?<!o)u_d|^ar_d', // accident, prudent
  '(?<![bf])li_g|ul_g|er_g|ur_g', // intelligent, indulgent, convergent, urgent
  '[bprt]_?u_l|(?:cel|i)_(?:va_)?l|^in_so_l|vi_?o_l|^ta_l', // turbulent, excellent, équivalent
  '[éi]_?m_?mi_n|é_mi_n|ti_n|ma_n', // éminent, continent, permanent
  '[io]_c|es_c|ac_c', // réticent, innocent, adolescent
  'mit_t|sou_v|cou_v|fer_v|ab_s|or_r|ur_r',
  "(?:^|')(?:mé_)?con_t|(?:^|')ar_g|(?:^|')a_g|(?:^|')ser_p|(?:^|'|ap_|ans_)pa_r",
  '[ct]i_?|(?<!b)li_?|^o_ri_', // patient, client
].join('|')

/**
 * Portuguese: a list, as the spelling does not tell and the rule for a stressed o would sing these
 * open, which songs use all the time. Plurals too.
 */
const CLOSED_O =
  'toda boca doce hoje sobre sopa gota garota bolsa esposa gorda boba tola doze fosse roxa mosca cebola'
const closedO = CLOSED_O.split(' ')
  .map((word) => word.split(/o(?=[^o]*$)/).map((part) => [...part].join('_')))
  .map(([before, after]) => `(?<=^${before})o(?=_${after}s?$)`)
  .join('|')

const LANGUAGES: Record<string, Rules> = {
  es: [
    ...HIATUS,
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
    ['(?<=^me)z(?=_z)', 'D'],
    ['^z|(?<=^mez_)z', 'D Z'],
    ['(?<=[V]_)(?<!^c[ao]_)s(?=_[V])|s(?=[bdgvmnlr])', 'Z'],
    ['gui', 'G W IY'],
    ['ui', 'UW ~IH'],
    ["gli(?=[aeou])|gli(?=')", 'L Y'],
    ['gli', 'L Y IY'],
    ['g_n', 'N Y'],
    ['sci(?=[aàoòuùeè])|sc(?=[eièé])', 'SH'],
    // a double consonant closes the note before it (uc-cel-lo, mag-gio, piaz-za)
    ['c(?=_c[eièéì])|z(?=_z)', 'T'],
    ['g(?=_g[eièéì])', 'D'],
    ["ci(?=[aàoòuùeè])|c(?=_'?[eièéì])", 'T SH'],
    ['gi(?=[aàoòuùeè])|g(?=_[eièéì])', 'D ZH'],
    ['ch', 'K'],
    ['gh', 'G'],
    ['qu', 'K W'],
    ['z', 'T S'],
    ['r_r', 'DX DX'],
    ['h', ''],
    ...VELAR_N,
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
    ['(?<!^ai_|dor_|for_|fer_|char_|nom_|pri_|ani_|[fs]u_|l_lu_)ments?$', 'M AA*'],
    [`(?<=${SOUNDED_ENT})ents?$`, 'AA*'],
    ["(?<=(?:^|-|')(?:[qg]u|[^V'-])*)e(?:s|nt)?$", 'AX'],
    ['e(?:s|nt)?$', ''],
    ['e[nm]~', 'AA*'],
    ...HIATUS,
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
    ...HIATUS,
    // stressed vowels that are more often open than closed; no accent marks them
    ['é|e(?=l%)|e(?=_l[ao]s?$)|e(?=_r(?:as?|o)$)|e(?=s_s?_?t?as?$)|(?<=qu)e(?=r$)', 'EH'],
    ["e(?=r_[^V'd-]{1,2}[aeo][ms]?$)|e(?=_(?:v[ae]|ga|[bdg]r[ae])[ms]?$)", 'EH'],
    [closedO, 'O'],
    ['ó|o(?=l%)|(?<!r_r)o(?=z$)|(?<=[nvp])o(?=s_sos?$)', 'AO'],
    // before the last a or e, but not before m, n, lh and ç: bola, forte, not folha, moça, amores
    ["o(?!_(?:lh|[Vmn]|res$)|[^V']*ç|r_que$)(?=(?:[qg]u|[^V'])+[ae][ms]?$)", 'AO'],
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
    // words in -tion are foreign ones: v and st keep their plain sounds and e is not weak
    ['(?<!s_)ti(?=on)', 'T S Y'],
    ['(?<!s_)ti(?=-on)', 'T S IY'],
    ['v(?=.*ti_on)', 'V'],
    ['(?<=.-)s(?=[tp].*ti_on)', 'S'],
    ['e(?=n-.*ti_on)', 'EH'],
    ['(?<=^[bg])e(?=-.*ti_on)', 'E'],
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
}
/** Latin letters of any other language, and Japanese in Latin letters */
const OTHER: Rules = [
  ['sh', 'SH'],
  ['ch', 'T SH'],
  ['ts', 'T S'],
  ['j', 'D ZH'],
  ['ng', 'NG'],
  ['y%', 'IY'],
]

/** Languages whose rules are data files, `spelling = phones` a line, loaded on use. */
const IN_FILES = ['la', 'nl', 'pl', 'cs', 'sv', 'tr', 'id', 'vi']
export const spellingFile = (lang: string): string | undefined =>
  lang === 'ms' ? 'sing-id.txt' : IN_FILES.includes(lang) ? `sing-${lang}.txt` : undefined

function rulesOf(lang: string): Rules {
  const file = spellingFile(lang)
  if (file && !LANGUAGES[lang])
    LANGUAGES[lang] = new TextDecoder()
      .decode(dataOf(file))
      .split('\n')
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.split(/ =(?: |$)/) as [string, string])
  return LANGUAGES[lang] ?? OTHER
}

/** Marks that say nothing about the sounds: the tones of Vietnamese, the stress signs of others. */
const ACCENTS: Record<string, RegExp> = {
  la: /[\u0300-\u0304\u0306]/g,
  nl: /[\u0300\u0301]/g,
  vi: /[\u0300\u0301\u0303\u0309\u0323]/g,
}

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

const NASAL_BEFORE: Record<string, PhoneName> = { P: 'M', B: 'M', T: 'N', D: 'N', K: 'NG', G: 'NG' }
/** In Portuguese a nasal vowel ends in an m, n or ng before a stop. */
const withNasalEnds = (sounds: Sound[]): Sound[] =>
  sounds.flatMap((sound, i) => {
    const end = sound.name.endsWith('*') && NASAL_BEFORE[sounds[i + 1]?.name ?? '']
    return end ? [sound, { name: end, note: sound.note }] : [sound]
  })

/** French words whose silent end is heard before a vowel: les en-fants, un a-mi, c'est elle */
const LIAISONS: [RegExp, PhoneName][] = [
  [/^(?:[ldmtsc]es|[nv]o[su]s?|ils|elles|dans|sans|chez|très|deux|trois|aux|plus)$/, 'Z'],
  [/(?:^|')(?:un|on|en|[mts]on|bien|rien)$/, 'N'],
  [/(?:^|')(?:est|sont|petit|grand|quand|tout)$/, 'T'],
]
/** A silent h lets the sound through; before most h + a, o, u, and these with e and i, none comes. */
const STARTS_WITH_VOWEL =
  /^(?:(?!oui|onz)[aàâeéèêiîoôuœy]|h(?:[eéè](?!-?ros|-?ris|urt|r-?s)|i(?!-?bou|-?ss|-?[ée])|u(?:-?m|î|i-?l)|y|om|on-?n|o-?r(?!s)|ô|ab|a-?b|ar-?m|a-?le))/

const clean = (text: string, lang: string) =>
  text
    .normalize('NFD')
    .replace(ACCENTS[lang] ?? '', '')
    .normalize('NFC')
    // a Turkish I is an ı
    .toLocaleLowerCase(lang === 'tr' ? 'tr' : 'en')
    .replace(/[’‘]/g, "'")
    .replace(/[\s\u203F-]+/g, ' ')
    .replace(/[^\p{L}\p{M}' ]/gu, '')
    .trim()

/**
 * The phones of a word's notes in Latin letters; a note may carry several words ("che il").
 * `inner`: the first text goes on with a word. `next` are the texts of the word after these.
 */
export function spelledPhones(
  texts: string[],
  lang: string,
  inner = false,
  next: string[] = [],
): PhoneName[][] {
  const rules = rulesOf(lang)
  const regex = matcher(rules)
  const words = `${inner ? '-' : ''}${texts.map((text) => clean(text, lang)).join('-')}`.split(' ')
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
    const following = () => next.map((text) => clean(text, lang)).join('-')
    if (!STARTS_WITH_VOWEL.test(after ?? following())) return
    const liaison = LIAISONS.find(([ending]) => ending.test(word))
    if (liaison) sounds.push({ name: liaison[1], note })
    else if (after !== undefined && sounds.at(-1)?.name === 'AX') sounds.pop()
  })
  const closed = lang === 'pt' ? withNasalEnds(sounds) : sounds
  return texts.map((_, i) =>
    joined(phonesOf(closed.flatMap((s) => (s.note === i ? [s.name] : [])).join(' '))).filter(
      (phone: string) => phone !== APART,
    ),
  )
}
