// SPDX-License-Identifier: Apache-2.0
// Page ids → addresses (docs/spec/help-site.md, URLs): every page lives under the section
// `/help`, the language first, as on the style site (owner, 2026-12-01): `apps/pdf` is
// `/help/apps/pdf` in English and `/de/help/apps/pdf` in German, the hub `help` is `/help`
// and `/de/help`. An id that names no page throws, unless the build runs with
// GLADOFFICE_HELP_ALLOW_MISSING=1 (until the content is merged), when the caller shows the
// link as plain text and the id is listed.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

/** the index pages, which always exist */
export const INDEX_IDS = ['help', 'apps', 'formats', 'convert'] as const

/**
 * Names a guide can never take, since a guide lives right under the section (Guide pages):
 * the index and kind names. `shortcuts` is the keyboard guide, above its apps' pages.
 */
export const NOT_GUIDE_IDS = [
  'help',
  'apps',
  'formats',
  'convert',
  'conversions',
  'guides',
] as const

/**
 * The address segment of a page id under the section: conversion ids keep their `convert/`
 * prefix (and their content folder), but the pages live under `conversions`, since `/convert`
 * is the app's (URLs; owner, 2026-11-16); a guide lives right under the section (`guides/ai`
 * is `/help/ai`, Guide pages); the hub is the section itself
 */
const segmentOf = (id: string) =>
  id === 'help'
    ? ''
    : id.startsWith('guides/')
      ? `/${id.slice(7)}`
      : `/${id === 'convert' || id.startsWith('convert/') ? `conversions${id.slice(7)}` : id}`

/** a language's section root: `/help`, `/de/help` */
export const helpRoot = (lang: string) => `${lang === 'en' ? '' : `/${lang}`}/help`

/** a page's path in a language: `/help/apps/pdf`, `/de/help/apps/pdf`, `/de/help` */
export const pathOf = (id: string, lang: string) => `${helpRoot(lang)}${segmentOf(id)}`

class MissingPageError extends Error {
  constructor(
    readonly id: string,
    readonly from?: string,
  ) {
    super(`help link to "${id}"${from ? ` in ${from}` : ''} names no page`)
  }
}

/** Whether a missing internal link is shown as text instead of failing the build. */
export const allowMissing = () => process.env.GLADOFFICE_HELP_ALLOW_MISSING === '1'

/** the page ids linked but missing in this build, for the build's list */
const missingLinks = new Map<string, Set<string>>()
/** where a build lists them, one `<id>\t<page>` a line (scripts/build-help.mjs prints it) */
const MISSING_FILE = join(process.cwd(), '.cache', 'help-missing.txt')

export function makeLinks(exists: (id: string) => boolean) {
  /** a page's path, or undefined (and noted) when it is missing and missing links are allowed */
  const href = (id: string, lang: string, from?: string): string | undefined => {
    if ((INDEX_IDS as readonly string[]).includes(id) || exists(id)) return pathOf(id, lang)
    if (!allowMissing()) throw new MissingPageError(id, from)
    let set = missingLinks.get(id)
    if (!set) missingLinks.set(id, (set = new Set()))
    if (from && !set.has(from)) {
      set.add(from)
      try {
        appendFileSync(MISSING_FILE, `${id}\t${from}\n`)
      } catch {
        // no cache folder (a test): the map keeps the list
      }
    }
    return undefined
  }
  return {
    href,
    exists: (id: string) => (INDEX_IDS as readonly string[]).includes(id) || exists(id),
  }
}
