// SPDX-License-Identifier: Apache-2.0
// The recipe part's words (docs/spec/conversions.md, 10.9), loaded with it on first use. A language
// has a file once its translation is delivered; until then it shows English.
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../i18n/runtime.svelte'
import { en } from './recipe-locales/en'

type Strings = Record<keyof typeof en, string>
const dictionary = reactiveStrings<Strings>(
  en,
  import.meta.glob<{ default: Strings }>(['./recipe-locales/*.ts', '!./recipe-locales/en.ts']),
)

/** for a note that is made once and does not follow its language */
export const recipeWordsLoaded = () => dictionary.stringsFor(currentLang())
export const recipeWord = (key: keyof Strings, params?: Params): string =>
  dictionary.text(currentLang(), key, params)
/** the name of an option or of one of its values, which the core module lists */
export const recipeName = (kind: 'option' | 'value', id: string): string =>
  recipeWord(`${kind} ${id}` as keyof Strings)
