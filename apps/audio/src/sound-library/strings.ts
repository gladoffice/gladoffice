// SPDX-License-Identifier: Apache-2.0
/**
 * The sound effects library's own strings (docs/spec/libraries.md, 4): a dictionary of its
 * own, in the view's chunk, so neither the shell nor the Audio editor's first open carries
 * them. English ships with the view; every other language is fetched when it opens in it.
 */
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type SoundLibraryKey = keyof typeof en

export const { stringsFor: soundLibraryStringsFor, text: soundLibraryText } = lazyStrings<
  Record<SoundLibraryKey, string>
>(
  en,
  import.meta.glob<{ default: Record<SoundLibraryKey, string> }>([
    './locales/*.ts',
    '!./locales/en.ts',
  ]),
)
