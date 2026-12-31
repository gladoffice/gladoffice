// SPDX-License-Identifier: Apache-2.0
import { spelledPhones } from '../src/sing/spelling'

/** IPA to the voice's nearest phone */
const IPA: Record<string, string> = Object.fromEntries(
  (
    'a A,ɑ AA,ɐ A,e E,ɛ EH,i IY,ɪ IH,o O,ɔ AO,u UW,ʊ UH,y UE,ʏ UE,ø OE,œ OE,ə AX,j Y,w W,ɥ W,' +
    'p P,b B,t T,d D,k K,ɡ G,f F,v V,s S,z Z,ʃ SH,ʒ ZH,ç X,x KH,h HH,m M,n N,ɲ N-Y,ŋ NG,l L,' +
    'ʎ L-Y,ɾ DX,r DX-DX,ʁ DX'
  )
    .split(',')
    .map((pair) => pair.replace('-', ' ').split(/ (.*)/).slice(0, 2)),
)
const OF_LANGUAGE: Record<string, Record<string, string>> = {
  de: { ʁ: 'R', r: 'R', ɐ: 'AH' },
  // the rules tell no open e and o from closed ones, as Italian spelling does not
  it: { ɛ: 'E', ɔ: 'O', r: 'DX' },
  es: { x: 'HH' },
}
const NASAL: Record<string, string> = { ɛ: 'AE', ɐ: 'AH' }

function expected(ipa: string, lang: string): string {
  const out: string[] = []
  let nasal = false
  const signs = [...ipa.replace(/[ẽĩõũ]/g, (c) => c.normalize('NFD')).replaceAll('ː', '')]
  signs.forEach((sign, i) => {
    if (sign === '\u0303') return
    const isNasal = signs[i + 1] === '\u0303'
    // the m, n or ng a nasal vowel ends in, after its glide
    if (nasal && !isNasal && !(/[wj]/.test(sign) && signs[i - 1] === '\u0303')) {
      out.push(/[pbm]/.test(sign) ? 'M' : /[tdn]/.test(sign) ? 'N' : 'NG')
      nasal = false
    }
    out.push((isNasal && NASAL[sign]) || (OF_LANGUAGE[lang]?.[sign] ?? IPA[sign] ?? `?${sign}`))
    nasal ||= isNasal
  })
  if (nasal) out.push('NG')
  return comparable(out.join(' '), lang)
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
    .replace(SINGLE[lang] ?? /\b(\w+)(?: \1\b)+/g, '$1')
}

/** The words of a list of `sing-spelling-words.ts` that are read with any sound wrong. */
export function misread(list: string, lang: string) {
  const words = list.split(',').map((entry) => entry.trim().split(' '))
  const errors = words.flatMap(([word, ipa]) => {
    const got = comparable(spelledPhones(word!.split('-'), lang).flat().join(' '), lang)
    const right = expected(ipa!, lang)
    return got === right ? [] : [`${word}: ${got} for ${right}`]
  })
  return { errors, count: words.length }
}
