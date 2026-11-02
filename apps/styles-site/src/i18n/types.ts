// SPDX-License-Identifier: Apache-2.0
import type en from './en'

/** English keys waiting for their translations; a dictionary without one shows the English. */
export const PENDING_KEYS = [
  'promptExamples',
  'promptFonts',
  'promptFontsGladoffice',
  'promptFontsGoogle',
  'promptFontsDownload',
] as const
export type PendingKey = (typeof PENDING_KEYS)[number]

/** Every dictionary has every English key but the pending ones (docs/spec/styles-site.md, Languages). */
export type Strings = Record<Exclude<keyof typeof en, PendingKey>, string> &
  Partial<Record<PendingKey, string>>
