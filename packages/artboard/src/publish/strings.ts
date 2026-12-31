// SPDX-License-Identifier: Apache-2.0
// The Publish dialog's strings, which load with it and not with the editor (docs/spec/i18n.md).
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { locale, t as shared } from '../i18n'
import { en } from './locales/en'

type Key = keyof typeof en

const strings = reactiveStrings(
  en,
  import.meta.glob<{ default: Record<Key, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

/** the editor's own `t` for a text that is not only the dialog's, such as Cancel */
export const t = (source: string, params?: Params): string =>
  source in en ? strings.text(locale.current, source as Key, params) : shared(source, params)
