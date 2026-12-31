// SPDX-License-Identifier: Apache-2.0
// The words of files other websites send (docs/spec/open-api.md), loaded with them on first use.
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../i18n/runtime.svelte'
import { en } from './locales/en'

type Strings = Record<keyof typeof en, string>
const dictionary = reactiveStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const openText = (key: keyof Strings, params?: Record<string, string>): string =>
  dictionary.text(currentLang(), key, params)
