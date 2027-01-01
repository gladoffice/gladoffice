// SPDX-License-Identifier: Apache-2.0
// What is typed in the tools, for as long as the page is open: a look at a document or at another
// tool loses nothing, and nothing is stored (docs/spec/tools.md, The page).
import { numbersIn } from '@gladoffice/tools-core/calc'
import { untrack } from 'svelte'
import { currentLang } from '../i18n/runtime.svelte'

const all = new Map<string, object>()

/** A part's own state, `first` on its first visit. */
export function kept<T extends object>(name: string, first: T): T {
  const made = $state(first)
  if (!all.has(name)) all.set(name, made)
  return all.get(name) as T
}
/** each test begins as a page just opened */
export const forgetKept = (): void => all.clear()

/** The same for typed numbers, which change their form with the language and not their value. */
export function keptNumbers<K extends string>(
  name: string,
  first: Record<K, string>,
): Record<K, string> {
  const state = kept(`${name} numbers`, { lang: currentLang(), typed: first })
  // before the page is drawn: it would show the old form's value in the new language
  $effect.pre(() => {
    const lang = currentLang()
    untrack(() => {
      for (const key in state.typed)
        if (lang !== state.lang) state.typed[key] = numbersIn(state.typed[key], state.lang, lang)
      state.lang = lang
    })
  })
  return state.typed
}
