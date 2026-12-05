// SPDX-License-Identifier: Apache-2.0
// Document properties › Info's shared words (docs/spec/document-info.md, Editors): one lazy
// dictionary for Docs, Sheets and the artboard, following a live language switch. A language
// has a file once its translation is delivered; until then it shows English.
import { reactiveStrings } from '../svelte/reactive-strings.svelte'
import { en } from './locales/en'

const strings = reactiveStrings(
  en,
  import.meta.glob<{ default: Record<keyof typeof en, string> }>([
    './locales/*.ts',
    '!./locales/en.ts',
  ]),
)

/** a word of the Info section in UI language `lang` */
export const docInfoText = (lang: string, key: keyof typeof en): string => strings.text(lang, key)
