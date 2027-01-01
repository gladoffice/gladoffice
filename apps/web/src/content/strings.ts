// SPDX-License-Identifier: Apache-2.0
// The strings of the pages for a website's content, which load with them (docs/spec/i18n.md).
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from '@gladoffice/ui/svelte/reactive-strings'
import { currentLang } from '../i18n/runtime.svelte'
import { en } from './locales/en'

export type ContentKey = keyof typeof en

const strings = reactiveStrings<Record<ContentKey, string>>(
  en,
  import.meta.glob<{ default: Record<ContentKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)

export const t = (key: ContentKey, params?: Params): string =>
  strings.text(currentLang(), key, params)

/** what an entry is to the website, and to this device */
export type EntryState = 'new' | 'draft' | 'live' | 'changed' | 'unread'
export const stateNames = {
  new: 'onlyHere',
  draft: 'draft',
  live: 'published',
  changed: 'changed',
  unread: 'unread',
} as const satisfies Record<EntryState, ContentKey>
