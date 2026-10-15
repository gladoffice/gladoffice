// SPDX-License-Identifier: Apache-2.0
// The page languages of the About and Privacy pages (docs/spec/site-pages.md): a
// language has pages exactly when it has a dictionary here. zh-TW is generated from zh.
import type { Lang } from '@gladoffice/i18n'
import { en, type SiteStrings } from './en'
import zh from './zh'
import zhTW from './zh-TW'

export const SITE_DICTIONARIES: Partial<Record<Lang, SiteStrings>> = { en, zh, 'zh-TW': zhTW }

export type { SiteKey, SiteStrings } from './en'
