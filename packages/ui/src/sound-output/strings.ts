// SPDX-License-Identifier: Apache-2.0
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'
import { en } from './en'

const { stringsFor, text } = lazyStrings<Record<keyof typeof en, string>>(
  en,
  import.meta.glob<{ default: typeof en }>(['./*.ts', '!./en.ts', '!./strings.ts']),
)

export const noSoundOutput = async (lang: string): Promise<string> =>
  text(await stringsFor(lang), uiLang(lang), 'noSoundOutput')
