// SPDX-License-Identifier: Apache-2.0
// The language of a text, among the 21 of the interface: by its script, else by the small words
// every text is full of. It chooses the models, so a wrong guess can be corrected in the dialog.
import type { Lang } from '@gladoffice/i18n'

const SCRIPTS: readonly [Lang, RegExp][] = [
  ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}]/gu],
  ['ko', /\p{Script=Hangul}/gu],
  ['ru', /\p{Script=Cyrillic}/gu],
  ['ar', /\p{Script=Arabic}/gu],
  ['he', /\p{Script=Hebrew}/gu],
  ['hi', /\p{Script=Devanagari}/gu],
  ['th', /\p{Script=Thai}/gu],
]
const TRADITIONAL = /[這個們來時為會對說國學與發經過還開關長門問題裡實點現應進動種樣後麼當義]/g
const SIMPLIFIED = /[这个们来时为会对说国学与发经过还开关长门问题里实点现应进动种样后么当义]/g

const WORDS: Partial<Record<Lang, string>> = {
  en: 'the of and to in is that for with as on are this by be was from at an it not or have',
  fr: 'le la les des et en du une un est que pour dans qui sur par au avec ce il ne pas sont aux',
  de: 'der die und das den von zu mit ist des im für auf ein eine dem nicht als auch es an werden wird',
  es: 'de la el los las y en que del un una por con para es se no al su como más lo',
  pt: 'de a o que e do da em um uma para com não os as no na dos das por mais ao é são',
  it: 'di il la che e per un una in del della è le con non i sono da gli al dei nel alla si',
  nl: 'de het een van en in is dat op te voor met zijn niet aan er om ook als bij worden wordt',
  pl: 'i w na z do się nie że jest to o jak od po za przez oraz dla są ze przy tym',
  cs: 'a v na se je že s z do o i pro jako za by ale jsou nebo podle při které který byl bylo',
  vi: 'và của là có các cho trong được một những với không người này đã để khi từ đến',
  id: 'yang dan di dari untuk dengan ini itu pada adalah dalam tidak akan karena bisa oleh ke kami anda',
  ms: 'yang dan di dari untuk dengan ini itu pada ialah dalam tidak akan kerana boleh oleh ke kami anda',
}
const words = Object.entries(WORDS).map(
  ([lang, list]) => [lang as Lang, new Set(list.split(' '))] as const,
)

const LATIN = /\p{Script=Latin}/gu
/** Whether a text can be in `lang` by its script; names in Latin letters stand in every language. */
export function couldBe(text: string, lang: Lang): boolean {
  const count = (script: RegExp) => text.match(script)?.length ?? 0
  const han = /\p{Script=Han}/gu
  const script = lang.startsWith('zh') ? han : SCRIPTS.find(([each]) => each === lang)?.[1]
  const own = count(script ?? LATIN) + (lang === 'ja' ? count(han) : 0)
  const foreign = count(/\p{L}/gu) - own - (script ? count(LATIN) : 0)
  return own > 0 && own >= foreign
}

/** `sure`: enough of the text says so to leave it untranslated when it is in the wanted language */
export function detectLanguage(text: string): { lang: Lang; sure: boolean } | null {
  const count = (script: RegExp) => text.match(script)?.length ?? 0
  const letters = count(/\p{L}/gu)
  if (!letters) return null
  for (const [lang, script] of SCRIPTS) {
    // Japanese has as many Chinese characters as its own, or more
    const share = count(script) / letters
    if (share > (lang === 'ja' ? 0.1 : 0.4)) return { lang, sure: share > 0.6 || lang === 'ja' }
  }
  if (count(/\p{Script=Han}/gu) / letters > 0.3) {
    const [traditional, simplified] = [count(TRADITIONAL), count(SIMPLIFIED)]
    return { lang: traditional > simplified ? 'zh-TW' : 'zh', sure: traditional !== simplified }
  }
  const spoken = text.toLowerCase().match(/\p{L}+/gu) ?? []
  const [best, second] = words
    .map(([lang, list]) => ({ lang, hits: spoken.filter((word) => list.has(word)).length }))
    .sort((a, b) => b.hits - a.hits)
  if (!best?.hits || best.hits === second!.hits) return null
  return { lang: best.lang, sure: best.hits >= 3 && best.hits >= 2 * second!.hits }
}
