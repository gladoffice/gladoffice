// SPDX-License-Identifier: Apache-2.0
// The strings of the Tools page and its frame, which load with them (docs/spec/i18n.md). Each
// tool has its own in its folder.
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../i18n/runtime.svelte'
import { en } from './locales/en'

export type ToolsKey = keyof typeof en

const strings = reactiveStrings<Record<ToolsKey, string>>(
  en,
  import.meta.glob<{ default: Record<ToolsKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const t = (key: ToolsKey, params?: Params): string =>
  strings.text(currentLang(), key, params)
