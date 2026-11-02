// SPDX-License-Identifier: Apache-2.0
// Deep links (docs/spec/shell.md, Deep links): `?lang=<code>`, `?template=<id>` and
// `?format=<id>&style=<id>` on any app address, used once on load and then removed from the
// address.
import { LANGS, type Lang } from '@gladoffice/i18n'
import { isBlankFormat, type BlankFormatId } from './blank-formats'

const PARAMS = ['lang', 'template', 'format', 'style'] as const

interface DeepLink {
  /** a supported interface language, to switch to and save */
  lang?: Lang
  /** a template id, to make a new document from */
  template?: string
  /** a blank document's format (Start blank in a style) */
  format?: BlankFormatId
  /** the visual style the blank starts in; only with a format */
  style?: string
}

/** a style id as stylepick writes them */
const STYLE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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
  const format = params.get('format')?.trim().toLowerCase() ?? ''
  if (isBlankFormat(format)) {
    out.format = format
    const style = params.get('style')?.trim().toLowerCase() ?? ''
    if (STYLE_ID.test(style)) out.style = style
  }
  return out
}

/**
 * The address without `lang`, `template`, `format` and `style` (path, other parameters and
 * hash kept), or undefined when it has none of them.
 */
export function addressWithoutDeepLink(href: string): string | undefined {
  const url = new URL(href)
  if (!PARAMS.some((name) => url.searchParams.has(name))) return undefined
  for (const name of PARAMS) url.searchParams.delete(name)
  return `${url.pathname}${url.search}${url.hash}`
}
