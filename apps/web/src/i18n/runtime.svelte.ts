// SPDX-License-Identifier: Apache-2.0
import { format, type Lang, type Params } from '@gladoffice/i18n'
import { applyDocumentLanguage } from '../language'
import { en, type ShellKey, type ShellStrings } from './en'

// One lazy chunk per language; the English strings are already in the bundle, but for those of
// late parts, which en-late.ts adds to the same object before a part that says them runs.
const shards = import.meta.glob<{ default: ShellStrings }>([
  './*.ts',
  '!./en*.ts',
  '!./runtime.svelte.ts',
])

const english = en as ShellStrings

let state = $state.raw<{ lang: Lang; strings: ShellStrings }>({ lang: 'en', strings: english })

/** The language the shell currently shows; reading it inside a component tracks changes. */
export function currentLang(): Lang {
  return state.lang
}

/**
 * Switch the interface language without reloading. The strings arrive before the
 * switch, so the page never mixes languages; on failure the old language stays and
 * the answer is the language actually shown. `wanted` is asked once they have arrived.
 */
export async function setLanguage(lang: Lang, wanted = () => true): Promise<Lang> {
  if (lang === state.lang) return lang
  let strings = english
  if (lang !== 'en') {
    const load = shards[`./${lang}.ts`]
    if (!load) return state.lang
    try {
      strings = (await load()).default
    } catch {
      // Offline before this language was ever fetched.
      return state.lang
    }
    if (!wanted()) return state.lang
  }
  state = { lang, strings }
  applyDocumentLanguage(lang)
  return lang
}

/** The strings shown now: the shell's controls get their English names by key from them. */
export const shownStrings = (): ShellStrings => state.strings

/** Translate; inside markup this re-renders when the language changes. */
export function t(key: ShellKey, params?: Params): string {
  return format(state.strings[key] ?? english[key], params, state.lang)
}
