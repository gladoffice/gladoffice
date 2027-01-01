// SPDX-License-Identifier: Apache-2.0
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../../i18n/runtime.svelte'
import { en } from './locales/en'

export type CalculatorKey = keyof typeof en

const strings = reactiveStrings<Record<CalculatorKey, string>>(
  en,
  import.meta.glob<{ default: Record<CalculatorKey, string> }>([
    './locales/*.ts',
    '!./locales/en.ts',
  ]),
)

export const t = (key: CalculatorKey, params?: Params): string =>
  strings.text(currentLang(), key, params)
