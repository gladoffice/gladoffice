// SPDX-License-Identifier: Apache-2.0
// Deep links (docs/spec/shell.md, Deep links): `?lang=<code>` and `?template=<id>` on any app
// address, used once on load and then removed from the address.
import { LANGS, type Lang } from '@gladoffice/i18n'

const PARAMS = ['lang', 'template'] as const

export interface DeepLink {
  /** a supported interface language, to switch to and save */
  lang?: Lang
  /** a template id, to make a new document from */
  template?: string
}

const byLowerCase = new Map<string, Lang>(LANGS.map((lang) => [lang.toLowerCase(), lang]))

/** What the address's query asks for; anything unsupported or malformed is left out. */
export function readDeepLink(search: string): DeepLink {
  let params: URLSearchParams
  try {
    params = new URLSearchParams(search)
  } catch {
    return {}
  }
  const out: DeepLink = {}
  const lang = byLowerCase.get((params.get('lang') ?? '').toLowerCase())
  if (lang) out.lang = lang
  const template = params.get('template')?.trim()
  if (template) out.template = template
  return out
}

/**
 * The address without `lang` and `template` (path, other parameters and hash kept), or
 * undefined when it has neither.
 */
export function addressWithoutDeepLink(href: string): string | undefined {
  const url = new URL(href)
  if (!PARAMS.some((name) => url.searchParams.has(name))) return undefined
  for (const name of PARAMS) url.searchParams.delete(name)
  return `${url.pathname}${url.search}${url.hash}`
}
