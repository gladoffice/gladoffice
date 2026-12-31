// SPDX-License-Identifier: Apache-2.0
// The Check Accessibility panel's texts for Docs, Slides and Sheets
// (docs/spec/document-accessibility.md). A language has a file once its translation is
// delivered; until then it shows English.
import type { Params } from '@gladoffice/i18n'
import { reactiveStrings } from './reactive-strings.svelte'
import { en } from '../accessibility-strings/locales/en'

const strings = reactiveStrings(
  en,
  import.meta.glob<{ default: Record<keyof typeof en, string> }>([
    '../accessibility-strings/locales/*.ts',
    '!../accessibility-strings/locales/en.ts',
  ]),
)

export type AccessibilityText = keyof typeof en

export const accessibilityText = (lang: string, key: AccessibilityText, params?: Params): string =>
  strings.text(lang, key, params)
