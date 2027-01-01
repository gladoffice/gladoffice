// SPDX-License-Identifier: Apache-2.0
// Every Cloudflare Pages site detaches the Network Error Logging headers Pages adds, so no
// browser sends error reports to Cloudflare (docs/spec/architecture.md, Build and hosting;
// docs/deploy-cloudflare.md, step 6). Lives here because the style site's two Pages
// sites are built here and the others by apps/web, which this package may import.
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FONT_SITE_HEADERS } from '@gladoffice/web/config/font-site'
import { writePictureSites } from '@gladoffice/web/config/picture-site'
import { PUBLIC_SITE_HEADERS, parseStaticHeaders } from '@gladoffice/web/config/static-headers'
import { writeContentSite } from '@gladoffice/web/config/usercontent'
import { SITES } from '../../../tools/release-manifest.mjs'
import { REPO } from '../src/lib/paths.mjs'
import { previewSiteHeaders } from '../src/lib/preview.mjs'

/** the `_headers` each build writes into `dir` */
function written(write: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-pages-headers-'))
  try {
    write(dir)
    return readFileSync(join(dir, '_headers'), 'utf8')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const pictureSite = written((dir) => {
  mkdirSync(join(dir, 'pictures'))
  writePictureSites(join(dir, 'pictures'), [dir])
})

const PAGES_SITES: Record<string, string> = {
  'dist-tmpl': PUBLIC_SITE_HEADERS,
  'dist-img': pictureSite,
  'dist-img1': pictureSite,
  'dist-img2': pictureSite,
  'dist-img3': pictureSite,
  'dist-font': FONT_SITE_HEADERS,
  'dist-font1': FONT_SITE_HEADERS,
  'dist-styles-thumb': PUBLIC_SITE_HEADERS,
  'dist-styles-preview': previewSiteHeaders("default-src 'none'"),
  'dist-usercontent': written((dir) => writeContentSite(dir, 'https://gladoffice.com/')),
}

describe('Pages sites', () => {
  it('every Pages site is listed here: each deployed folder not served by gladoffice.com', () => {
    const pages = Object.entries(SITES)
      .filter(([, url]) => url !== 'https://gladoffice.com/')
      .map(([folder]) => folder)
    expect(Object.keys(PAGES_SITES).sort()).toEqual(pages.sort())
  })

  it.each(Object.entries(PAGES_SITES))("%s's _headers removes NEL and Report-To", (_, text) => {
    const rules = parseStaticHeaders(text)
    const everywhere = rules.find((rule) =>
      ['/', '/a.woff2', '/b/c.html'].every((p) => rule.path.test(p)),
    )
    expect(everywhere?.detach).toEqual(expect.arrayContaining(['NEL', 'Report-To']))
    for (const rule of rules)
      for (const name of Object.keys(rule.headers))
        expect(['nel', 'report-to']).not.toContain(name.toLowerCase())
  })

  it("the style site's build writes the public headers into the thumbnail site", () => {
    const build = readFileSync(join(REPO, 'apps/styles-site/scripts/build.mjs'), 'utf8')
    expect(build).toContain("writeFileSync(join(THUMB_OUT, '_headers'), PUBLIC_SITE_HEADERS)")
  })
})
