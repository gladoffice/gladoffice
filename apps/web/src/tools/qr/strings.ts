// SPDX-License-Identifier: Apache-2.0
// The strings of the QR code tool, which load with it (docs/spec/i18n.md).
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../../i18n/runtime.svelte'
import { en } from './locales/en'

export type QrKey = keyof typeof en

const strings = reactiveStrings<Record<QrKey, string>>(
  en,
  import.meta.glob<{ default: Record<QrKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const t = (key: QrKey, params?: Params): string => strings.text(currentLang(), key, params)
