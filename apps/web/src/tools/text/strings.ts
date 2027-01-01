// SPDX-License-Identifier: Apache-2.0
// The strings of the Text tool, which load with it (docs/spec/i18n.md).
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../../i18n/runtime.svelte'
import { en } from './locales/en'

export type TextKey = keyof typeof en

const strings = reactiveStrings<Record<TextKey, string>>(
  en,
  import.meta.glob<{ default: Record<TextKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const t = (key: TextKey, params?: Params): string => strings.text(currentLang(), key, params)
