// SPDX-License-Identifier: Apache-2.0
// The page languages of About, Privacy, Licences and 404 (docs/spec/site-pages.md): a
// language has pages exactly when it has a dictionary here. zh-TW is generated from zh.
import type { Lang } from '@gladoffice/i18n'
import { en, type SiteStrings } from './en'
import zh from './zh'
import zhTW from './zh-TW'
import fr from './fr'
import de from './de'
import es from './es'
import ja from './ja'
import ko from './ko'
import pt from './pt'
import it from './it'
import ru from './ru'
import ar from './ar'
import hi from './hi'
import id from './id'
import vi from './vi'
import th from './th'
import nl from './nl'
import pl from './pl'
import cs from './cs'
import ms from './ms'
import he from './he'

export const SITE_DICTIONARIES: Partial<Record<Lang, SiteStrings>> = {
  en,
  fr,
  zh,
  'zh-TW': zhTW,
  de,
  es,
  ja,
  ko,
  pt,
  it,
  ru,
  ar,
  hi,
  id,
  vi,
  th,
  nl,
  pl,
  cs,
  ms,
  he,
}

export type { SiteKey, SiteStrings } from './en'
