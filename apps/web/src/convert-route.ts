// SPDX-License-Identifier: Apache-2.0
/**
 * The Batch convert page's route (docs/spec/conversions.md, 10.4): `#/convert?to=<ext>` and
 * `&from=<ext>[,<ext>…]`, read from the hash or, as a host redirect may leave it, from the
 * address's search. Values are lower-cased without a leading dot; the page drops the ones the
 * conversion table does not know.
 */

/** what the route asks for: a target extension for all, and the source extensions to accept */
export interface ConvertRoute {
  to?: string
  from: string[]
}

const NAMES = ['to', 'from'] as const

/** another name of a target the writers name otherwise (conversions.md, 10.4) */
const TARGET_ALIASES: Record<string, string> = {
  jpeg: 'jpg',
  tiff: 'tif',
  htm: 'html',
  midi: 'mid',
  markdown: 'md',
}

const extension = (value: string) => value.trim().toLowerCase().replace(/^\./, '')

/** the page's query: the hash's own, else the search's `to` and `from` */
export function convertQuery(hash: string, search = ''): string {
  const at = hash.indexOf('?')
  if (at >= 0) return hash.slice(at + 1)
  const params = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const name of NAMES) for (const value of params.getAll(name)) kept.append(name, value)
  return kept.toString()
}

/** `to=PDF&from=.png,jpg` → `{ to: 'pdf', from: ['png', 'jpg'] }` */
export function parseConvertQuery(query: string): ConvertRoute {
  const params = new URLSearchParams(query)
  const named = extension(params.get('to') ?? '')
  const to = TARGET_ALIASES[named] ?? named
  const from = [
    ...new Set(params.getAll('from').flatMap((list) => list.split(',').map(extension))),
  ].filter(Boolean)
  return to ? { to, from } : { from }
}

/** the address without the search's `to` and `from` once the page has read them; undefined when it has none */
export function addressWithoutConvertQuery(href: string): string | undefined {
  const url = new URL(href)
  if (!NAMES.some((name) => url.searchParams.has(name))) return undefined
  for (const name of NAMES) url.searchParams.delete(name)
  return `${url.pathname}${url.search}${url.hash}`
}
