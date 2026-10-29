// SPDX-License-Identifier: Apache-2.0
// Where the style site reads its data and keeps its renders (docs/spec/styles-site.md).
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SITE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const REPO = join(SITE_ROOT, '..', '..')
export const TEMPLATES = join(REPO, 'packages', 'templates')
export const STYLEPICK = join(REPO, 'packages', 'stylepick')
/** renders kept between builds: never committed (.gitignore) */
export const CACHE = join(SITE_ROOT, '.cache')

/**
 * Category by category, each by template id: the site's lists keep this order, not the
 * catalogue's newest first (template-semantics.md, Creation time).
 * @returns {{ id: string, category: string, styles: string[], [k: string]: unknown }[]}
 */
export function readCatalog() {
  const dir = join(TEMPLATES, 'src', 'catalog')
  /** @type {(a: { id: string }, b: { id: string }) => number} */
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  return readdirSync(dir)
    .filter((f) => /^[a-z0-9-]+\.json$/.test(f))
    .sort()
    .flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')).sort(byId))
}

/** @returns {{ id: string, group: string, en: string, zh: string }[]} */
export function readStyles() {
  return JSON.parse(readFileSync(join(TEMPLATES, 'styles', 'styles.json'), 'utf8'))
}
