// SPDX-License-Identifier: Apache-2.0
import { translationOf, type StringKey, type TFunc } from '@gladoffice/docs-core/i18n/locale'
import type { Params } from '@gladoffice/i18n'

type Source = { text: string; key?: StringKey; params?: Params }

/**
 * The status bar's message. A message that was just translated from a string key keeps
 * the key, so it reads in the new language after a live language switch
 * (docs/spec/docs-cross-cutting-ui.md, Theme and language); other text stays as given.
 */
export function createStatusLine(t: TFunc) {
  let source = $state.raw<Source>({ text: '' })
  const text = $derived(source.key ? t(source.key, source.params) : source.text)
  return {
    get text() {
      return text
    },
    set(value: string | ((previous: string) => string)) {
      const next = typeof value === 'function' ? value(text) : value
      const origin = translationOf(next)
      source = origin ? { text: next, ...origin } : { text: next }
    },
  }
}
