// SPDX-License-Identifier: Apache-2.0
// The sitemap index of the four Workers' folders (docs/spec/architecture.md, Build and hosting).
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { writeSitemapIndex } from '../sitemap-index.mjs'

test('the sitemap index lists the sitemaps of the style, Help and docs folders', () => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-sitemaps-'))
  try {
    const at = (dir, files) => {
      mkdirSync(join(root, dir), { recursive: true })
      for (const file of files) writeFileSync(join(root, dir, file), '<urlset/>')
    }
    at('dist', ['sitemap-app.xml', 'sitemap.xml', 'index.html'])
    at('dist-styles', ['sitemap-styles-en.xml', 'sitemap-styles-zh.xml', '_headers'])
    at('dist-help', ['sitemap-help-en.xml', 'sitemap-help-de.xml', 'help.html'])
    at('dist-docs', ['sitemap-docs-en.xml', 'docs.html'])
    const dist = join(root, 'dist')
    const sites = [
      join(root, 'dist-styles'),
      join(root, 'dist-help'),
      join(root, 'dist-docs'),
      join(root, 'none'),
    ]
    writeSitemapIndex({ dist, sites, siteUrl: 'https://gladoffice.com/' })
    const listed = [
      ...readFileSync(join(dist, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g),
    ].map((m) => m[1])
    assert.deepEqual(listed, [
      'https://gladoffice.com/sitemap-app.xml',
      'https://gladoffice.com/sitemap-docs-en.xml',
      'https://gladoffice.com/sitemap-help-de.xml',
      'https://gladoffice.com/sitemap-help-en.xml',
      'https://gladoffice.com/sitemap-styles-en.xml',
      'https://gladoffice.com/sitemap-styles-zh.xml',
    ])
    // the app's build alone: its own sitemap only
    writeSitemapIndex({ dist, sites: [], siteUrl: 'https://gladoffice.com/' })
    assert.equal(readFileSync(join(dist, 'sitemap.xml'), 'utf8').match(/<sitemap>/g).length, 1)
    // never without the app's build
    assert.throws(
      () => writeSitemapIndex({ dist: join(root, 'none'), sites, siteUrl: 'https://x/' }),
      /build:web/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
