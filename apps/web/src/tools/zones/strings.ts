// SPDX-License-Identifier: Apache-2.0
// The strings of Time zones, which load with it (docs/spec/i18n.md).
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../../i18n/runtime.svelte'
import { en } from './locales/en'

type Key = keyof typeof en

const strings = reactiveStrings<Record<Key, string>>(
  en,
  import.meta.glob<{ default: Record<Key, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const t = (key: Key, params?: Params): string => strings.text(currentLang(), key, params)
