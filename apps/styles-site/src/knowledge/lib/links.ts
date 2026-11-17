// SPDX-License-Identifier: Apache-2.0
// Page ids → addresses (docs/spec/knowledge-site.md, URLs): `apps/pdf` is `/apps/pdf` in
// English and `/de/apps/pdf` in German. An id that names no page throws, unless the build runs
// with GLADOFFICE_KNOWLEDGE_ALLOW_MISSING=1 (until the content is merged), when the caller
// shows the link as plain text and the id is listed.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

/** the index pages, which always exist */
export const INDEX_IDS = ['knowledge', 'apps', 'formats', 'convert'] as const

/**
 * The address segment of a page id: conversion ids keep their `convert/` prefix (and their
 * content folder), but the pages live under `/conversions`, since `/convert` is the app's
 * (URLs; owner, 2026-11-16)
 */
const segmentOf = (id: string) =>
  id === 'convert' || id.startsWith('convert/') ? `conversions${id.slice(7)}` : id

/** a page's path in a language: `/apps/pdf`, `/de/apps/pdf`, `/conversions/heic-to-jpg` */
export const pathOf = (id: string, lang: string) =>
  `${lang === 'en' ? '' : `/${lang}`}/${segmentOf(id)}`

class MissingPageError extends Error {
  constructor(
    readonly id: string,
    readonly from?: string,
  ) {
    super(`knowledge link to "${id}"${from ? ` in ${from}` : ''} names no page`)
  }
}

/** Whether a missing internal link is shown as text instead of failing the build. */
export const allowMissing = () => process.env.GLADOFFICE_KNOWLEDGE_ALLOW_MISSING === '1'

/** the page ids linked but missing in this build, for the build's list */
const missingLinks = new Map<string, Set<string>>()
/** where a build lists them, one `<id>\t<page>` a line (scripts/build-knowledge.mjs prints it) */
const MISSING_FILE = join(process.cwd(), '.cache', 'knowledge-missing.txt')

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
  return { href, exists: (id: string) => (INDEX_IDS as readonly string[]).includes(id) || exists(id) }
}
