// SPDX-License-Identifier: Apache-2.0
/**
 * The AI fill option's own strings (docs/spec/image-editor.md, Content-aware fill, AI mode): a
 * dictionary of its own, in the options' chunk, so the picture editor's first open does not
 * carry them. English ships with the option; every other language is fetched when it first
 * shows in it.
 */
import { lazyStrings } from '@gladoffice/i18n/lazy-strings'
import { en } from './locales/en'

export type AiFillKey = keyof typeof en

export const { stringsFor: aiFillStringsFor, text: aiFillText } = lazyStrings<
  Record<AiFillKey, string>
>(
  en,
  import.meta.glob<{ default: Record<AiFillKey, string> }>(['./locales/*.ts', '!./locales/en.ts']),
)
export { en as aiFillEn }
