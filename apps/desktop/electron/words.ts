// SPDX-License-Identifier: Apache-2.0
// The main process's own dialog words: the addon's (native/core/locales, docs/spec/ai-acp.md,
// Native confirmation), in the system's language, English for a missing one. Traditional
// Chinese is generated at build time and not in git, so it falls back to English here.
import ar from '../native/core/locales/ar.json'
import cs from '../native/core/locales/cs.json'
import de from '../native/core/locales/de.json'
import en from '../native/core/locales/en.json'
import es from '../native/core/locales/es.json'
import fr from '../native/core/locales/fr.json'
import he from '../native/core/locales/he.json'
import hi from '../native/core/locales/hi.json'
import id from '../native/core/locales/id.json'
import it from '../native/core/locales/it.json'
import ja from '../native/core/locales/ja.json'
import ko from '../native/core/locales/ko.json'
import ms from '../native/core/locales/ms.json'
import nl from '../native/core/locales/nl.json'
import pl from '../native/core/locales/pl.json'
import pt from '../native/core/locales/pt.json'
import ru from '../native/core/locales/ru.json'
import th from '../native/core/locales/th.json'
import vi from '../native/core/locales/vi.json'
import zh from '../native/core/locales/zh.json'

export type Word = keyof typeof en
type Table = Partial<Record<Word, string>>

const LOCALES: Record<string, Table> = {
  ar,
  cs,
  de,
  en,
  es,
  fr,
  he,
  hi,
  id,
  it,
  ja,
  ko,
  ms,
  nl,
  pl,
  pt,
  ru,
  th,
  vi,
  zh,
}

export function words(language: string): (key: Word) => string {
  const tag = language.toLowerCase()
  const traditional = /^zh-(tw|hk|mo|hant)/.test(tag)
  const table = traditional ? {} : (LOCALES[tag] ?? LOCALES[tag.split('-')[0]!] ?? {})
  return (key) => (table[key]?.trim() ? table[key]! : en[key])
}
