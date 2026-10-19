// SPDX-License-Identifier: Apache-2.0
import type { Lang } from './i18n'

const ROUTE_PREFIX: Record<Lang, string> = { en: '', zh: '/zh', fr: '/fr' }

/** A byeskills site path in `lang`; `path` is the English path, starting with "/". */
export function href(lang: Lang, path: string): string {
  const prefix = ROUTE_PREFIX[lang]
  if (path === '/') return prefix || '/'
  return prefix + path
}
