// SPDX-License-Identifier: Apache-2.0
/**
 * The library browser's own strings (the gallery frame's rail title, count, searching and
 * clear): English loads with the browser, other languages when first needed, so none of them
 * is in the picture editor's first open (image-editor.md, Budgets).
 */
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type LibraryKey = keyof typeof en

type LibraryStrings = Record<LibraryKey, string>

export const { stringsFor: libraryStringsFor, text: libraryText } = lazyStrings<LibraryStrings>(
  en,
  import.meta.glob<{ default: LibraryStrings }>(['./locales/*.ts', '!./locales/en.ts']),
)

export { en as libraryEn }
