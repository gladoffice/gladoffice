// SPDX-License-Identifier: Apache-2.0
/**
 * The Knowledge site's page weight (docs/spec/knowledge-site.md, Build and hosting › Page
 * weight): a format or conversion page's HTML under 60 KB, the conversions index under
 * 400 KB, dist-knowledge/ under 250 MB. Used by scripts/build-knowledge.mjs and the tests.
 */
import { lstatSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

export const WEIGHT_BUDGET = { page: 60_000, convertIndex: 400_000, site: 250_000_000 }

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
        if (name.endsWith('.html')) pages.push({ file: relative(out, path).split('\\').join('/'), size: st.size })
      }
    }
  }
  walk(out)
  // the page id without the language folder: `de/formats/epub.html` → `formats/epub`
  const idOf = (file) => file.replace(/\.html$/, '').replace(/^[a-z]{2}(?:-[A-Z]{2})?\//, '')
  const over = []
  for (const p of pages) {
    const id = idOf(p.file)
    const limit = id === 'convert' ? WEIGHT_BUDGET.convertIndex : /^(formats|convert)\//.test(id) ? WEIGHT_BUDGET.page : undefined
    if (limit && p.size > limit) over.push(`${p.file}: ${p.size} bytes (budget ${limit})`)
  }
  if (site > WEIGHT_BUDGET.site) over.push(`dist-knowledge: ${site} bytes (budget ${WEIGHT_BUDGET.site})`)
  const largest = [...pages].sort((a, b) => b.size - a.size).slice(0, 5)
  const typical = (prefix) => {
    const sizes = pages.filter((p) => p.file.startsWith(prefix)).map((p) => p.size).sort((a, b) => a - b)
    return sizes.length ? { median: sizes[sizes.length >> 1], max: sizes.at(-1) } : undefined
  }
  return { site, pages: pages.length, largest, over, apps: typical('apps/'), formats: typical('formats/'), convert: typical('convert/') }
}
