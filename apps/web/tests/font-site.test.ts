// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Fonts site: what the build writes for the font site.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { allowFontSite, writeFontFiles, writeFontSite } from '../config/font-site'
import { parseStaticHeaders, headersForPath } from '../config/static-headers'

/** A hosted font folder: the manifest and one family with a slice, its faces and license. */
function hosted(root: string): string {
  const dir = join(root, 'hosted')
  mkdirSync(join(dir, 'inter'), { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), '{"version":1,"families":{}}')
  writeFileSync(join(dir, 'inter', 'faces.json'), '{"ranges":[],"faces":[]}')
  writeFileSync(join(dir, 'inter', '0123456789abcdef.woff2'), 'wOF2')
  writeFileSync(join(dir, 'inter', 'OFL.txt'), 'license')
  return dir
}

describe('font site build', () => {
  it('writes the font site with public headers', () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-font-site-'))
    const out = join(root, 'dist-font')
    expect(writeFontSite(hosted(root), out)).toBe(5)
    expect(readdirSync(out).sort()).toEqual(['_headers', 'inter', 'manifest.json'])
    expect(readdirSync(join(out, 'inter')).sort()).toEqual([
      '0123456789abcdef.woff2',
      'OFL.txt',
      'faces.json',
    ])
    const source = readFileSync(join(out, '_headers'), 'utf8')
    const rules = parseStaticHeaders(source)
    const at = (path: string) => headersForPath(rules, path)
    for (const path of [
      '/inter/0123456789abcdef.woff2',
      '/inter/faces.json',
      '/inter/OFL.txt',
      '/manifest.json',
    ]) {
      expect(at(path)['Access-Control-Allow-Origin'], path).toBe('*')
      expect(at(path)['Cross-Origin-Resource-Policy'], path).toBe('same-site')
      // a host joins the values of rules matching the same path: one rule per path sets it
      expect(
        rules.filter((rule) => rule.path.test(path) && 'Cache-Control' in rule.headers).length,
        path,
      ).toBeLessThanOrEqual(1)
    }
    expect(at('/inter/0123456789abcdef.woff2')['Cache-Control']).toBe(
      'public, max-age=31536000, immutable',
    )
    expect(at('/inter/faces.json')['Cache-Control']).toBe('no-cache')
    expect(at('/manifest.json')['Cache-Control']).toBe('no-cache')
  })

  it("writes the main site's fonts folder without headers of its own", () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-font-site-'))
    const out = join(root, 'dist', 'fonts')
    expect(writeFontFiles(hosted(root), out)).toBe(4)
    expect(readdirSync(out).sort()).toEqual(['inter', 'manifest.json'])
  })

  it("allows the font site in the main site's CSP", () => {
    const csp =
      "default-src 'self'; font-src 'self' data: blob:; connect-src 'self' blob: https:; img-src 'self'"
    expect(allowFontSite(csp, 'https://font0.gladoffice.com/')).toBe(
      "default-src 'self'; font-src 'self' data: blob: https://font0.gladoffice.com; connect-src 'self' blob: https: https://font0.gladoffice.com; img-src 'self'",
    )
    expect(() => allowFontSite("default-src 'self'", 'https://font0.gladoffice.com/')).toThrow()
  })
})
