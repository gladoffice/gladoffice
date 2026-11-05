// SPDX-License-Identifier: Apache-2.0
/**
 * The language of the user's message, for the reply-language line (docs/spec/ai.md, Prompt
 * caching): a script names its language; Latin text is named only when it reads as
 * English. Undefined when unsure: the generic directive then stands alone.
 */
const SCRIPTS: [RegExp, string][] = [
  [/[぀-ヿ]/g, 'Japanese'],
  [/[가-힯ᄀ-ᇿ]/g, 'Korean'],
  [/[一-鿿㐀-䶿]/g, 'Chinese'],
  [/[؀-ۿ]/g, 'Arabic'],
  [/[֐-׿]/g, 'Hebrew'],
  [/[Ѐ-ӿ]/g, 'Russian'],
  [/[฀-๿]/g, 'Thai'],
  [/[ऀ-ॿ]/g, 'Hindi'],
]
const ENGLISH = new Set(
  'the a an and or to of in on for with is are be this that it my our your please make add change put move use from by as at all every new'.split(
    ' ',
  ),
)

export function replyLanguage(text: string): string | undefined {
  const letters = (text.match(/\p{L}/gu) ?? []).length
  if (!letters) return undefined
  const counts = SCRIPTS.map(([re, name]) => [name, (text.match(re) ?? []).length] as const)
  // kana makes Han Japanese
  const japanese = counts.find(([name]) => name === 'Japanese')![1]
  for (const [name, count] of counts)
    if (count / letters >= 0.3 || (name === 'Chinese' && japanese && count + japanese >= letters * 0.3))
      return name === 'Chinese' && japanese ? 'Japanese' : name
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  const english = words.filter((word) => ENGLISH.has(word)).length
  return words.length && english >= Math.min(2, words.length) && english / words.length >= 0.15
    ? 'English'
    : undefined
}

/** The line after the reply-language directive that names the language, or ''. */
export const replyLanguageLine = (text: string): string => {
  const name = replyLanguage(text)
  return name ? ` The user's latest message is in ${name}: reply in ${name}.` : ''
}
