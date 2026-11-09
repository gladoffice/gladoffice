// SPDX-License-Identifier: Apache-2.0
// A style's words beyond its name (docs/spec/styles-site.md, Languages, Pages): its aliases,
// keywords and tags, as the style page lists them, the JSON-LD names them and the search
// index holds them (`searchEntries`). Pure.
import type { BrowseDefs } from './browse'
import { entryOf, type Entry } from './search-core'
import type { SiteLang, Style, StyleTag } from './types'
import { browseUrl } from './urls'

/** a row under the style's name: its label's string key and its items, a tag's with a link */
interface WordRow {
  key: 'alsoCalled' | 'keywordsLabel' | 'tagsLabel'
  items: { name: string; href?: string }[]
}

/** the separator of a row's items (and the facts'): `、` in Chinese and Japanese */
export const listSeparator = (lang: SiteLang) =>
  lang === 'zh' || lang === 'zh-TW' || lang === 'ja' ? '、' : ', '

/** a tag's name in the page's language: the mood filter's name of its pole */
function tagName(tag: StyleTag, axes: BrowseDefs['axes']): string {
  const axis = axes.find((a) => a.id === tag.axis)
  return axis ? (tag.pole < 0 ? axis.low : axis.high) : tag.id
}

/** a tag's link: Home with the mood filter leaning to its pole, which every tagged style passes */
const tagLink = (lang: SiteLang, tag: StyleTag) =>
  browseUrl(lang, { mood: { [tag.axis]: tag.pole }, page: 1 })

const tagsOf = (style: Style, tags: Record<string, StyleTag>) =>
  style.tags.flatMap((id) => (tags[id] ? [tags[id]] : []))

/** the rows under the style's name: aliases, keywords, tags; all items, empty rows left out */
export function wordRows(
  style: Style,
  lang: SiteLang,
  tags: Record<string, StyleTag>,
  axes: BrowseDefs['axes'],
): WordRow[] {
  const plain = (list: string[]) => list.map((name) => ({ name }))
  const rows: WordRow[] = [
    { key: 'alsoCalled', items: plain(style.aliases[lang]) },
    { key: 'keywordsLabel', items: plain(style.keywords[lang]) },
    {
      key: 'tagsLabel',
      items: tagsOf(style, tags).map((t) => ({ name: tagName(t, axes), href: tagLink(lang, t) })),
    },
  ]
  return rows.filter((row) => row.items.length > 0)
}

/** the JSON-LD's `alternateName`: the aliases, each once, never the name */
export const alternateNames = (style: Style, lang: SiteLang) => [
  ...new Set(style.aliases[lang].filter((t) => t !== style.names[lang])),
]

/** the words search matches besides the name: aliases, keywords, then tag names and words */
function searchWords(
  style: Style,
  lang: SiteLang,
  tags: Record<string, StyleTag>,
  axes: BrowseDefs['axes'],
): string[] {
  const words = [...style.aliases[lang], ...style.keywords[lang]]
  for (const t of tagsOf(style, tags)) words.push(tagName(t, axes), ...t.words[lang])
  return [...new Set(words)]
}

/** the search index of one language (`search-<lang>.json`): an entry per style */
export const searchEntries = (
  styles: readonly Style[],
  lang: SiteLang,
  tags: Record<string, StyleTag>,
  axes: BrowseDefs['axes'],
): Entry[] =>
  styles.map((s) =>
    entryOf(
      s.id,
      s.names[lang],
      searchWords(s, lang, tags, axes),
      lang === 'en' ? [] : [s.names.en, ...s.aliases.en, ...s.keywords.en],
      s.aliases[lang][0],
    ),
  )
