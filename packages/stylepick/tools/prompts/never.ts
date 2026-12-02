// SPDX-License-Identifier: Apache-2.0
/**
 * A style's never list (data/never.json; docs/spec/stylepick.md 4.5) as the final check's
 * sentences in a data language (8.1, Final check): the flags, hues and largest corner, then each
 * item's options by their names in that language (English where a name is missing).
 */
import type { DataLang } from '../../src/core/i18n'
import { ITEMS as NEVER_ITEMS, type Item as NeverItem } from '../../src/items/types'
import { complete } from '../../src/prompt'
import { PROMPT_EN } from '../../src/prompt/strings'
import { PROMPT_AR } from '../../src/prompt/strings-ar'
import { PROMPT_CS } from '../../src/prompt/strings-cs'
import { PROMPT_DE } from '../../src/prompt/strings-de'
import { PROMPT_ES } from '../../src/prompt/strings-es'
import { PROMPT_FR } from '../../src/prompt/strings-fr'
import { PROMPT_HE } from '../../src/prompt/strings-he'
import { PROMPT_HI } from '../../src/prompt/strings-hi'
import { PROMPT_ID } from '../../src/prompt/strings-id'
import { PROMPT_IT } from '../../src/prompt/strings-it'
import { PROMPT_JA } from '../../src/prompt/strings-ja'
import { PROMPT_KO } from '../../src/prompt/strings-ko'
import { PROMPT_MS } from '../../src/prompt/strings-ms'
import { PROMPT_NL } from '../../src/prompt/strings-nl'
import { PROMPT_PL } from '../../src/prompt/strings-pl'
import { PROMPT_PT } from '../../src/prompt/strings-pt'
import { PROMPT_RU } from '../../src/prompt/strings-ru'
import { PROMPT_TH } from '../../src/prompt/strings-th'
import { PROMPT_VI } from '../../src/prompt/strings-vi'
import { PROMPT_ZH } from '../../src/prompt/strings-zh'
import type { PromptStrings } from '../../src/prompt/style-prompt'
import { ROOT, readJson } from '../lib/data'
import { readNever, type StyleNever } from '../lib/never-list'

/** each data language's prompt strings (zh-TW is converted from zh after rendering) */
const STRINGS: Record<DataLang, PromptStrings> = {
  en: PROMPT_EN,
  ar: PROMPT_AR,
  cs: PROMPT_CS,
  de: PROMPT_DE,
  es: PROMPT_ES,
  fr: PROMPT_FR,
  he: PROMPT_HE,
  hi: PROMPT_HI,
  id: PROMPT_ID,
  it: PROMPT_IT,
  ja: PROMPT_JA,
  ko: PROMPT_KO,
  ms: PROMPT_MS,
  nl: PROMPT_NL,
  pl: PROMPT_PL,
  pt: PROMPT_PT,
  ru: PROMPT_RU,
  th: PROMPT_TH,
  vi: PROMPT_VI,
  zh: PROMPT_ZH,
}

let lists: Record<string, StyleNever> | undefined
const names = new Map<string, Map<string, Record<string, string>>>()
/** an item's option names by id; colour also holds the styles' own colours */
function namesOf(item: NeverItem): Map<string, Record<string, string>> {
  let map = names.get(item)
  if (!map) {
    const files = item === 'colour' ? ['colour', 'style-colours'] : [item]
    map = new Map(
      files.flatMap((f) =>
        readJson<{ id: string; name: Record<string, string> }[]>(`data/items/${f}.json`).map(
          (o) => [o.id, o.name] as const,
        ),
      ),
    )
    names.set(item, map)
  }
  return map
}

/** The style's never list as sentences in `lang`; undefined for a style without a list. */
export function neverText(id: string, lang: DataLang): string[] | undefined {
  lists ??= readNever(ROOT)
  const never = lists[id]
  if (!never) return undefined
  const s = STRINGS[lang]
  const w = complete(s.never, PROMPT_EN.never!)
  // a sentence in the English fallback words joins with English punctuation, not 、 or ：
  const english = w === PROMPT_EN.never
  const own = { lines: s.lines, shapes: s.shapes, photos: s.photos, icons: s.icons }
  const label: Record<NeverItem, string> = { ...w.items, ...own }
  const latin = (item?: NeverItem) => s.punct.space || (english && !(item && item in own))
  const out = [
    ...(never.flags ?? []).map((f) => w.flags[f]),
    ...(never.hues?.length
      ? [w.hues.replace('{hues}', never.hues.map((h) => w.hue[h]).join(latin() ? ', ' : '、'))]
      : []),
    ...(never.maxRadius === undefined
      ? []
      : [
          never.maxRadius === 0
            ? w.rounded
            : w.radius.replace('{pct}', String(Math.round(never.maxRadius * 100))),
        ]),
    ...NEVER_ITEMS.flatMap((item) => {
      const ids = never[item]
      if (!ids?.length) return []
      const named = ids.map((o) => {
        const name = namesOf(item).get(o)
        if (!name) throw new Error(`never.json ${id}: unknown ${item} option ${o}`)
        return name[lang] ?? name.en!
      })
      // semicolons, since some option names hold a comma ("Hand-drawn, light")
      return latin(item)
        ? [`${label[item]}${s.punct.space ? s.punct.colon : ': '}${named.join('; ')}`]
        : [`${label[item]}${s.punct.colon}${named.join('、')}`]
    }),
  ]
  return out.length ? out : undefined
}
