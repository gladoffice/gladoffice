// SPDX-License-Identifier: Apache-2.0
import { spelledPhones } from '../src/sing/spelling'

/** IPA to the voice's nearest phone */
const IPA: Record<string, string> = table(
  'a A,ɑ AA,ɐ A,e E,ɛ EH,i IY,ɪ IH,o O,ɔ AO,u UW,ʊ UH,y UE,ʏ UE,ø OE,œ OE,ə AX,j Y,w W,ɥ W,' +
    'p P,b B,t T,d D,k K,ɡ G,f F,v V,s S,z Z,ʃ SH,ʒ ZH,ç X,x KH,h HH,m M,n N,ɲ N-Y,ŋ NG,l L,' +
    'ʎ L-Y,ɾ DX,r DX-DX,ʁ DX',
)
function table(pairs: string): Record<string, string> {
  return Object.fromEntries(
    pairs.split(',').map((pair) => {
      const [sign, phones = ''] = pair.trim().split(' ')
      return [sign!, phones.replaceAll('-', ' ')]
    }),
  )
}
const OF_LANGUAGE: Record<string, Record<string, string>> = {
  de: { ʁ: 'R', r: 'R', ɐ: 'AH' },
  // the rules tell no open e and o from closed ones, as Italian spelling does not
  it: { ɛ: 'E', ɔ: 'O', r: 'DX' },
  es: { x: 'HH' },
  // nor does Latin spelling
  la: table('ɛ E,ɔ O,r DX,ɱ N,ʷ W,ʲ,w W'),
  nl: table('r DX,ɣ KH,ɦ HH,ʋ V,ʏ OE,œy OE-UE,ɑu AA-W'),
  pl: table('r DX,r̝ ZH,ɘ IH,ɨ IH,ʂ SH,ʐ ZH,ɕ X,ʑ ZH,ɫ L'),
  cs: table('r DX,ɦ HH,c T-Y,ɟ D-Y,r̝̊ DX-SH,r̝ DX-ZH,r̩ AX-DX,l̩ AX-L,m̩ AX-M,ʔ,ɣ HH'),
  sv: table('r DX,ɵ OE,ʉ UE,ɧ SH,ɕ X,ʈ T,ɖ D,ɳ N,ɭ L,ʂ SH,æ EH,ʏ UE,t͡ɕ X,ə EH,¹,²'),
  tr: table('ɛ E,ɔ O,æ E,ɑ A,ɐ A,ɯ EU,c K,ɟ G,ɫ L,β V,ʊ UW,ɪ IY,ɣ,ɰ,r DX'),
  id: table('ɛ E,ɔ O,ɪ IY,ʊ UW,ʔ K,r DX,v F,ɑ A'),
  vi: table(
    'aː A,əː EE,ɨ EU,ï IY,ʔ,ɗ D,ɓ B,tʰ T-HH,t͡ɕ D-X,ɹ Z,ɣ G,˧,˦,˨,˩,˥,ˀ,' +
      // the glides Hanoi has before its last ng, nh, c and ch are not sung
      'awŋ͡m AO-NG,əwŋ͡m O-NG,ʊwŋ͡m UW-NG,awk͡p AO-K,əwk͡p O-K,ʊwk͡p UW-K,əjŋ̟ E-NG,əjk̟ E-K',
  ),
}
const NASAL: Record<string, string> = { ɛ: 'AE', ɐ: 'AH' }

/** A transcription's signs: those of several characters the language has a phone for, else single ones. */
function signsOf(ipa: string, lang: string): string[] {
  const long = Object.keys(OF_LANGUAGE[lang] ?? {})
    .filter((sign) => sign.length > 1)
    .sort((a, b) => b.length - a.length)
  return (
    ipa
      .replace(/[ẽĩõũ]/g, (c) => c.normalize('NFD'))
      .replaceAll('w\u0303', '\u0303')
      .match(new RegExp([...long, '.'].join('|'), 'gu')) ?? []
  ).filter((sign) => sign !== 'ː' && !/^[\u0300-\u0302\u0304-\u036F]$/.test(sign))
}

function expected(ipa: string, lang: string): string {
  const out: string[] = []
  const signs = signsOf(ipa, lang)
  signs.forEach((sign, i) => {
    if (sign === '\u0303') return
    const plain = OF_LANGUAGE[lang]?.[sign] ?? IPA[sign] ?? `?${sign}`
    if (signs[i + 1] !== '\u0303') return out.push(plain)
    out.push(`${(lang !== 'pl' && NASAL[sign]) || plain}*`)
    // the m, n or ng a Portuguese nasal vowel ends in before a stop
    const next = lang === 'pt' ? (signs[i + 2] ?? '') : ''
    if (/^[pbtdkɡ]/.test(next)) out.push(/^[pb]/.test(next) ? 'M' : /^[td]/.test(next) ? 'N' : 'NG')
  })
  return comparable(out.filter(Boolean).join(' '), lang)
}

/** what a double sound may not pass for: in Spanish the rolled r, in Italian any */
const SINGLE: Record<string, RegExp> = { es: /\b((?!DX)\w+)(?: \1\b)+/g, it: /(?!)/g }

/** Glides and the ends of diphthongs are one here, and so are a double sound and a single one. */
function comparable(phones: string, lang: string): string {
  const slides = phones
    .replace(/~I[HY]/g, 'Y')
    .replace(/~UH/g, 'W')
    .replaceAll('~', '')
  const german = slides.replace(/\b(AO?) (?:IH|UE)\b/g, '$1 Y').replace(/\bA UH\b/g, 'A W')
  return (lang === 'de' ? german : slides)
    .replace(/NG (?=[KG])/g, 'N ')
    .replace(/\bN Y (?=N Y|[TD] (?:X|SH|ZH))/g, (_, at, all) =>
      all.startsWith('N Y', at + 4) ? '' : 'N ',
    )
    .replace(SINGLE[lang] ?? /\b(\w+)(?: \1\b)+/g, '$1')
}

/** The sounds a word is read with and those its transcription asks for, one string each. */
export const heard = (word: string, lang: string) =>
  comparable(spelledPhones(word.split('-'), lang).flat().join(' '), lang)
export { expected }

/** The words of a list of `sing-spelling-words.ts` that are read with any sound wrong. */
export function misread(list: string, lang: string) {
  const words = list.split(',').map((entry) => entry.trim().split(' '))
  const errors = words.flatMap(([word, ipa]) => {
    const got = heard(word!, lang)
    const right = expected(ipa!, lang)
    return got === right ? [] : [`${word}: ${got} for ${right}`]
  })
  return { errors, count: words.length }
}
