// SPDX-License-Identifier: Apache-2.0
/**
 * The library browser's own strings (docs/spec/gallery-frame.md): a dictionary of its own, in
 * the browser's chunk, so the picture editor's first open does not carry them. English ships
 * with the browser; every other language is fetched when the browser first opens in it.
 */
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type LibraryKey = keyof typeof en

export const { stringsFor: libraryStringsFor, text: libraryText } = lazyStrings<
  Record<LibraryKey, string>
>(
  en,
  import.meta.glob<{ default: Record<LibraryKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)
