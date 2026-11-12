// SPDX-License-Identifier: Apache-2.0
// Adding the style site into the main site's build (docs/spec/styles-site.md, Deploying with
// the main site).
import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { addStyleSite, mergeHeaders } from '../add-styles-site.mjs'
import { styleSiteHeaderErrors } from '../check-web-build.mjs'

const APP =
  "/*\n  Content-Security-Policy: default-src 'self'\n  Cross-Origin-Embedder-Policy: require-corp\n"
const STYLES =
  "# The style site (docs/spec/styles-site.md, Header rules): x\n/styles/*\n  ! Content-Security-Policy\n  ! Cross-Origin-Embedder-Policy\n  ! Content-Security-Policy-Report-Only\n  Content-Security-Policy: default-src 'self'\n"

test("the header rules keep the app's policy and give /styles/ its own, once", () => {
  const merged = mergeHeaders(APP, STYLES)
  assert.ok(merged.startsWith(APP))
  assert.deepEqual(styleSiteHeaderErrors(merged, true), [])
  // merging again replaces the style site's rules instead of adding them twice
  assert.equal(mergeHeaders(merged, STYLES), merged)
})

test('the style site is merged into dist, every language, with its sitemaps in the index', () => {
  const root = mkdtempSync(join(tmpdir(), 'add-styles-'))
  try {
    const dist = join(root, 'dist')
    const styles = join(root, 'dist-styles')
    mkdirSync(join(dist, 'styles'), { recursive: true })
    writeFileSync(join(dist, 'styles', 'stale.html'), 'old')
    writeFileSync(join(dist, 'index.html'), 'app')
    writeFileSync(join(dist, '_headers'), APP)
    writeFileSync(join(dist, 'sitemap-app.xml'), '<urlset/>')
    mkdirSync(join(styles, 'styles', 'nl'), { recursive: true })
    writeFileSync(join(styles, 'styles', 'nl', 'woodcut.html'), 'page')
    writeFileSync(join(styles, 'styles', 'woodcut.html'), 'en')
    writeFileSync(join(styles, 'sitemap-styles-en.xml'), '<urlset/>')
    writeFileSync(join(styles, 'sitemap-styles-nl.xml'), '<urlset/>')
    writeFileSync(join(styles, '_headers'), STYLES)
    addStyleSite({ dist, styles, siteUrl: 'https://gladoffice.com/' })
    assert.equal(readFileSync(join(dist, 'styles', 'nl', 'woodcut.html'), 'utf8'), 'page')
    assert.equal(readFileSync(join(dist, 'styles', 'woodcut.html'), 'utf8'), 'en')
    assert.equal(readFileSync(join(dist, 'sitemap-styles-nl.xml'), 'utf8'), '<urlset/>')
    // one project: nothing is written beside dist
    assert.deepEqual(readdirSync(root).sort(), ['dist', 'dist-styles'])
    assert.equal(existsSync(join(dist, 'styles', 'stale.html')), false)
    assert.equal(existsSync(join(dist, 'styles', '_headers')), false)
    assert.deepEqual(styleSiteHeaderErrors(readFileSync(join(dist, '_headers'), 'utf8'), true), [])
    const index = readFileSync(join(dist, 'sitemap.xml'), 'utf8')
    assert.deepEqual(
      [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]),
      [
        'https://gladoffice.com/sitemap-app.xml',
        'https://gladoffice.com/sitemap-styles-en.xml',
        'https://gladoffice.com/sitemap-styles-nl.xml',
      ],
    )
    // a build for local review (pictures and fonts linked from the repository) is refused
    mkdirSync(join(styles, 'styles', '_img'))
    assert.throws(() => addStyleSite({ dist, styles, siteUrl: 'https://gladoffice.com/' }), /local/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('a style site without its thumbnail or preview site is refused', () => {
  for (const folder of ['thumb', 'preview']) {
    const root = mkdtempSync(join(tmpdir(), 'add-styles-'))
    try {
      const dist = join(root, 'dist')
      const styles = join(root, 'dist-styles')
      mkdirSync(dist, { recursive: true })
      writeFileSync(join(dist, 'index.html'), 'app')
      writeFileSync(join(dist, '_headers'), APP)
      mkdirSync(join(styles, 'styles', folder), { recursive: true })
      writeFileSync(join(styles, '_headers'), STYLES)
      const name = folder === 'thumb' ? 'THUMBS' : 'PREVIEWS'
      assert.throws(
        () => addStyleSite({ dist, styles, siteUrl: 'https://gladoffice.com/' }),
        new RegExp(`styles/${folder}/.*GLADOFFICE_STYLES_${name}_URL`),
      )
      // nothing was merged
      assert.equal(existsSync(join(dist, 'styles')), false)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }
})

test('a sparse build is never deployed', () => {
  const root = mkdtempSync(join(tmpdir(), 'add-styles-'))
  try {
    const dist = join(root, 'dist')
    const styles = join(root, 'dist-styles')
    mkdirSync(join(styles, 'styles'), { recursive: true })
    mkdirSync(dist, { recursive: true })
    writeFileSync(join(dist, 'index.html'), 'app')
    writeFileSync(join(dist, '_headers'), APP)
    writeFileSync(join(dist, 'gladoffice-build.json'), JSON.stringify({ sparse: true }))
    writeFileSync(join(styles, '_headers'), STYLES)
    assert.throws(
      () => addStyleSite({ dist, styles, siteUrl: 'https://gladoffice.com/' }),
      /sparse.*GLADOFFICE_SPARSE_BUILD/,
    )
    assert.equal(existsSync(join(dist, 'styles')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
