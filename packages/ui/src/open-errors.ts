// SPDX-License-Identifier: Apache-2.0
// What Docs, Sheets and Slides say about a file they cannot open yet: it has a password, or
// its converter was never downloaded (docs/spec/docs-encrypted-files.md); and of a PDF they
// exported, which of its text search does not find (conversions.md, Export front door). One
// lazy dictionary.
import type { Params } from '@gladoffice/i18n'
import { lazyStrings, uiLang } from '@gladoffice/i18n/lazy-strings'
import { en } from './open-errors/en'

type OpenErrorKey = keyof typeof en
type OpenErrorStrings = Record<OpenErrorKey, string>

const { stringsFor, text } = lazyStrings<OpenErrorStrings>(
  en,
  import.meta.glob<{ default: OpenErrorStrings }>(['./open-errors/*.ts', '!./open-errors/en.ts']),
)

export const openErrorText = async (
  lang: string,
  key: OpenErrorKey,
  params?: Params,
): Promise<string> => text(await stringsFor(lang), uiLang(lang), key, params)
