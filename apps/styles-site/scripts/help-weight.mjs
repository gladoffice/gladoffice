// SPDX-License-Identifier: Apache-2.0
/**
 * The Help site's page weight (docs/spec/help-site.md, Build and hosting › Page
 * weight): the typical (median) English format or conversion page's HTML under 60 KB and no
 * English one over 100 KB (a format that is a hub, such as PDF, lists dozens of conversions; a
 * translation in a script of two or three UTF-8 bytes a character may be heavier, owner
 * 2026-11-17), the conversions index under 400 KB, dist-help/ under 400 MB (the shared
 * chrome alone is about 38 KB a page; the spec says why the site is not under 250 MB yet).
 * Used by scripts/build-help.mjs and the tests.
 */
import { lstatSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

export const WEIGHT_BUDGET = {
  typical: 60_000,
  page: 100_000,
  convertIndex: 400_000,
  site: 400_000_000,
}

/** a page file's language folder: `de/help/formats/epub.html` → `de/` */
const LANG_FOLDER = /^[a-z]{2}(?:-[A-Z]{2})?\//

/** the sizes of the built site, its largest pages and every page over its budget */
export function pageWeights(out) {
  const pages = []
  let site = 0
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (lstatSync(path).isSymbolicLink()) continue
      const st = statSync(path)
      if (st.isDirectory()) walk(path)
      else {
        site += st.size
        if (name.endsWith('.html'))
          pages.push({ file: relative(out, path).split('\\').join('/'), size: st.size })
      }
    }
  }
  walk(out)
  // the page id without the language and the section: `de/help/formats/epub.html` → `formats/epub`
  const idOf = (file) =>
    file
      .replace(/\.html$/, '')
      .replace(LANG_FOLDER, '')
      .replace(/^help\//, '')
  const over = []
  for (const p of pages) {
    const id = idOf(p.file)
    const english = !LANG_FOLDER.test(p.file)
    const limit =
      id === 'conversions'
        ? WEIGHT_BUDGET.convertIndex
        : english && /^(formats|conversions)\//.test(id)
          ? WEIGHT_BUDGET.page
          : undefined
    if (limit && p.size > limit) over.push(`${p.file}: ${p.size} bytes (budget ${limit})`)
  }
  if (site > WEIGHT_BUDGET.site)
    over.push(`dist-help: ${site} bytes (budget ${WEIGHT_BUDGET.site})`)
  // the typical page: the median English format and conversion page
  for (const kind of ['help/formats/', 'help/conversions/']) {
    const sizes = pages
      .filter((p) => p.file.startsWith(kind))
      .map((p) => p.size)
      .sort((a, b) => a - b)
    const median = sizes[sizes.length >> 1]
    if (median > WEIGHT_BUDGET.typical)
      over.push(`the typical ${kind} page: ${median} bytes (budget ${WEIGHT_BUDGET.typical})`)
  }
  const largest = [...pages].sort((a, b) => b.size - a.size).slice(0, 5)
  const typical = (prefix) => {
    const sizes = pages
      .filter((p) => p.file.startsWith(prefix))
      .map((p) => p.size)
      .sort((a, b) => a - b)
    return sizes.length ? { median: sizes[sizes.length >> 1], max: sizes.at(-1) } : undefined
  }
  return {
    site,
    pages: pages.length,
    largest,
    over,
    apps: typical('help/apps/'),
    formats: typical('help/formats/'),
    convert: typical('help/conversions/'),
  }
}
