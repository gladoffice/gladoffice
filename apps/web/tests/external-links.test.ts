// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { expect, it } from 'vitest'

const root = resolve('../..')
// Document content and exports have their own link semantics. No generated assets or tests.
const excluded = new Set([
  'node_modules',
  'dist',
  'target',
  'vendor',
  'tests',
  'test',
  'fixtures',
  'generated',
  'assets',
  'hosted',
  'library',
  'export',
  'native',
  '.git',
  'tools',
  'scripts',
  // the style site's renders: exported templates, document content (docs/spec/styles-site.md)
  '.cache',
  '.astro',
])
function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      if (excluded.has(entry.name)) return []
      if (entry.name === 'templates' && folder !== join(root, 'packages')) return []
      return sources(path)
    }
    return /\.(?:svelte|[cm]?[jt]sx?|html|json)$/.test(entry.name) &&
      !/\.(?:test|spec)\./.test(entry.name)
      ? [path]
      : []
  })
}

// it reads about 700 MB of sources and JSON: 4 s here, over 30 s on GitHub's macOS runner
// (release suite os-build, 2026-12-21)
const READS_THE_TREE = { timeout: 180_000 }

it('app UI sources and translated HTML strings keep external anchors safe', READS_THE_TREE, () => {
  let checked = 0
  for (const file of [...sources(join(root, 'apps')), ...sources(join(root, 'packages'))]) {
    const source = readFileSync(file, 'utf8').replace(/\\(["'])/g, '$1')
    for (const [tag] of source.matchAll(/<a\s[^>]*>/gi)) {
      // only a tag that may link to another site is parsed: a JSDOM fragment for every anchor
      // took over 30 s on GitHub's runner (ci.yml burn-ins, 2026-12-20)
      if (!/href\s*=\s*["']?\s*(?:https?:)?\/\//i.test(tag)) continue
      // a match that is no element is code that builds markup (site-pages.ts finds the
      // Help link with `<a href="${hub}"`, ...), not an anchor of its own
      const a = JSDOM.fragment(tag).querySelector('a')
      if (!a) continue
      const href = a.getAttribute('href')
      if (!href || !/^(?:https?:)?\/\//i.test(href)) continue
      const url = new URL(href, 'https://gladoffice.com/')
      if (url.origin === 'https://gladoffice.com') continue
      const where = `${relative(root, file)}: ${href}`
      expect(a.target, where).toBe('_blank')
      expect(a.relList.contains('noopener'), where).toBe(true)
      expect(a.relList.contains('noreferrer'), where).toBe(true)
      checked++
    }
  }
  expect(checked).toBeGreaterThan(0)
})
