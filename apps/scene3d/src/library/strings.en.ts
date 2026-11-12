// SPDX-License-Identifier: Apache-2.0
/**
 * The model library browser's strings: the `library…` keys of the editor's dictionary
 * (`../locales/en.ts`, the one English source). The editor passes its whole dictionary as
 * the browser's `strings`; this is the English default.
 */
import { en } from '../locales/en'

type LibraryKey = Extract<keyof typeof en, `library${string}`>

export const libraryStrings = Object.fromEntries(
  Object.entries(en).filter(([key]) => /^library[A-Z]/.test(key)),
) as Record<LibraryKey, string>

export type LibraryStrings = Record<LibraryKey, string>
