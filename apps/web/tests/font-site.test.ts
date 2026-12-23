// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Fonts site: what the build writes for the font site.
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { describe, expect, it, afterAll } from 'vitest'
import {
  allowFontSite,
  familyCss,
  faceZips,
  writeFontFiles,
  writeFontSites,
} from '../config/font-site'
import { faceKey } from '@gladoffice/fonts/face-rule'
import { parseStaticHeaders, headersForPath } from '../config/static-headers'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

/** Two slices of a variable family, one with a width range, and an italic face. */
const FACES = {
  ranges: ['U+0000-00FF', 'U+0100-024F'],
  faces: [
    { weight: [100, 900], stretch: [75, 100], file: '0123456789abcdef.woff2', sha256: 'x', r: 0 },
    { weight: [100, 900], file: '1123456789abcdef.woff2', sha256: 'x', r: 1 },
    { weight: [400, 400], italic: true, file: '2123456789abcdef.woff2', sha256: 'x', r: 0 },
  ],
}

/** A hosted font folder: the manifest and one family with its slices, faces and license. */
function hosted(root: string): string {
  const dir = join(root, 'hosted')
  mkdirSync(join(dir, 'inter'), { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), '{"version":1,"families":{"Inter":{"slug":"inter"}}}')
  writeFileSync(join(dir, 'inter', 'faces.json'), JSON.stringify(FACES))
  for (const face of FACES.faces) writeFileSync(join(dir, 'inter', face.file), 'wOF2')
  writeFileSync(join(dir, 'inter', 'OFL.txt'), 'license')
  return dir
}

describe('font site build', () => {
  it('writes the font site with public headers', () => {
    const root = tempDir('gladoffice-font-site-')
    const out = join(root, 'dist-font')
    // 3 slices, faces, licence, manifest; font.css, a zip per face and _headers
    expect(writeFontSites(hosted(root), [out], ['https://font0.gladoffice.com/'])).toEqual([10])
    expect(readdirSync(out).sort()).toEqual(['_headers', 'inter', 'manifest.json'])
    expect(readdirSync(join(out, 'inter')).sort()).toEqual([
      '0123456789abcdef.woff2',
      '1123456789abcdef.woff2',
      '2123456789abcdef.woff2',
      'OFL.txt',
      'faces.json',
      'font.css',
      'inter-100-900.zip',
      'inter-400-italic.zip',
    ])
    expect(readFileSync(join(out, 'inter', 'font.css'), 'utf8')).toContain(
      'src:url("https://font0.gladoffice.com/inter/0123456789abcdef.woff2")',
    )
    const source = readFileSync(join(out, '_headers'), 'utf8')
    const rules = parseStaticHeaders(source)
    const at = (path: string) => headersForPath(rules, path)
    for (const path of [
      '/inter/0123456789abcdef.woff2',
      '/inter/faces.json',
      '/inter/font.css',
      '/inter/inter-100-900.zip',
      '/inter/OFL.txt',
      '/manifest.json',
    ]) {
      expect(at(path)['Access-Control-Allow-Origin'], path).toBe('*')
      expect(at(path)['Cross-Origin-Resource-Policy'], path).toBe('cross-origin')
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
    // fixed names a prompt gives: revalidated, never cached for good
    expect(at('/inter/font.css')['Cache-Control']).toBe('no-cache')
    expect(at('/inter/inter-100-900.zip')['Cache-Control']).toBe('no-cache')
    expect(at('/manifest.json')['Cache-Control']).toBe('no-cache')
  })

  it('puts each family on the font site its slug gives', () => {
    // docs/spec/architecture.md, Fonts site: a font1- family on font1, the others on font0
    const root = tempDir('gladoffice-font-site-')
    const dir = hosted(root)
    cpSync(join(dir, 'inter'), join(dir, 'font1-wenkai'), { recursive: true })
    writeFileSync(
      join(dir, 'manifest.json'),
      '{"version":1,"families":{"Inter":{"slug":"inter"},"WenKai":{"slug":"font1-wenkai"}}}',
    )
    const sites = ['https://font0.gladoffice.com/', 'https://font1.gladoffice.com/']
    const outs = [join(root, 'dist-font'), join(root, 'dist-font1')]
    expect(writeFontSites(dir, outs, sites)).toEqual([10, 9])
    expect(readdirSync(outs[0]!).sort()).toEqual(['_headers', 'inter', 'manifest.json'])
    expect(readdirSync(outs[1]!).sort()).toEqual(['_headers', 'font1-wenkai'])
    expect(readFileSync(join(outs[1]!, 'font1-wenkai', 'font.css'), 'utf8')).toContain(
      'src:url("https://font1.gladoffice.com/font1-wenkai/0123456789abcdef.woff2")',
    )
    expect(readFileSync(join(outs[1]!, '_headers'), 'utf8')).toBe(
      readFileSync(join(outs[0]!, '_headers'), 'utf8'),
    )
    // a family whose site the build does not list fails it
    expect(() => writeFontSites(dir, outs.slice(0, 1), sites.slice(0, 1))).toThrow(
      /font1-wenkai belongs on font site 1/,
    )
  })

  it("writes the main site's fonts folder without headers of its own", () => {
    const root = tempDir('gladoffice-font-site-')
    const out = join(root, 'dist', 'fonts')
    expect(writeFontFiles(hosted(root), out)).toBe(7)
    expect(readdirSync(out).sort()).toEqual(['inter', 'manifest.json'])
    // a stylesheet beside the files, and no download
    expect(readFileSync(join(out, 'inter', 'font.css'), 'utf8')).toContain(
      'src:url("0123456789abcdef.woff2")',
    )
    expect(readdirSync(join(out, 'inter')).filter((name) => name.endsWith('.zip'))).toEqual([])
  })

  it("writes a family's font.css from its faces, absolute on the font site or relative", () => {
    const css = familyCss('Inter', FACES as never, 'https://font0.gladoffice.com/inter/')
    const rules = css.split('\n').filter((l) => l.startsWith('@font-face'))
    expect(rules).toEqual([
      '@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-stretch:75% 100%;font-display:swap;src:url("https://font0.gladoffice.com/inter/0123456789abcdef.woff2") format("woff2");unicode-range:U+0000-00FF;}',
      '@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-display:swap;src:url("https://font0.gladoffice.com/inter/1123456789abcdef.woff2") format("woff2");unicode-range:U+0100-024F;}',
      '@font-face{font-family:"Inter";font-style:italic;font-weight:400;font-display:swap;src:url("https://font0.gladoffice.com/inter/2123456789abcdef.woff2") format("woff2");unicode-range:U+0000-00FF;}',
    ])
    expect(familyCss('Inter', FACES as never)).toContain('src:url("1123456789abcdef.woff2")')
  })

  it("zips each face's files, licence and a relative font-<face>.css, the same every time", () => {
    const root = tempDir('gladoffice-font-site-')
    const dir = join(hosted(root), 'inter')
    const zips = faceZips(dir, 'Inter', FACES as never)
    expect([...zips.keys()]).toEqual(['100-900', '400-italic'])
    const upright = unzipSync(zips.get('100-900')!)
    expect(Object.keys(upright).sort()).toEqual([
      '0123456789abcdef.woff2',
      '1123456789abcdef.woff2',
      'OFL.txt',
      'font-100-900.css',
    ])
    const only = (key: string) => ({
      ranges: FACES.ranges,
      faces: FACES.faces.filter((face) => faceKey(face as never) === key),
    })
    expect(new TextDecoder().decode(upright['font-100-900.css'])).toBe(
      familyCss('Inter', only('100-900') as never),
    )
    expect(new TextDecoder().decode(upright['OFL.txt'])).toBe('license')
    const italic = unzipSync(zips.get('400-italic')!)
    expect(Object.keys(italic).sort()).toEqual([
      '2123456789abcdef.woff2',
      'OFL.txt',
      'font-400-italic.css',
    ])
    expect(new TextDecoder().decode(italic['font-400-italic.css'])).toContain(
      'font-style:italic;font-weight:400;',
    )
    expect(faceZips(dir, 'Inter', FACES as never)).toEqual(zips)
  })

  it('a zip carries the same date in every time zone', () => {
    // the desktop app pins the zips of its own build, and the site serves another machine's
    const dir = join(hosted(tempDir('gladoffice-font-site-')), 'inter')
    const zip = faceZips(dir, 'Inter', FACES as never).get('100-900')!
    // the first entry's DOS time and date: 00:00 on 2026-01-01
    expect([...zip.slice(10, 14)]).toEqual([0, 0, 0x21, 0x5c])
  })

  // docs/spec/fonts.md, The math font: the real hosted folder, through the same pipeline
  it('the font site carries the math font with its stylesheet and download', () => {
    const real = fileURLToPath(new URL('../../../packages/fonts/hosted/', import.meta.url))
    const manifest = JSON.parse(readFileSync(join(real, 'manifest.json'), 'utf8')) as {
      families: Record<string, { slug: string; math?: boolean }>
    }
    const math = manifest.families['STIX Two Math']!
    expect(math).toMatchObject({ slug: 'stixtwomath', math: true })
    const root = tempDir('gladoffice-font-site-')
    const dir = join(root, 'hosted')
    cpSync(join(real, 'stixtwomath'), join(dir, 'stixtwomath'), { recursive: true })
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({ version: 1, families: { 'STIX Two Math': math } }),
    )
    const out = join(root, 'dist-font')
    // the face, faces.json, licence, manifest; font.css, one zip and _headers
    expect(writeFontSites(dir, [out], ['https://font0.gladoffice.com/'])).toEqual([7])
    expect(readdirSync(join(out, 'stixtwomath')).sort()).toEqual([
      '094191335def3f04.woff2',
      'OFL.txt',
      'faces.json',
      'font.css',
      'stixtwomath-400.zip',
    ])
    expect(readFileSync(join(out, 'stixtwomath', '094191335def3f04.woff2')).length).toBe(551_908)
    expect(readFileSync(join(out, 'stixtwomath', 'font.css'), 'utf8')).toContain(
      '@font-face{font-family:"STIX Two Math";font-style:normal;font-weight:400;font-display:swap;' +
        'src:url("https://font0.gladoffice.com/stixtwomath/094191335def3f04.woff2") format("woff2");}',
    )
  })

  it('names a face by its weight or weight range and style', () => {
    expect(faceKey({ weight: [400, 400] })).toBe('400')
    expect(faceKey({ weight: [100, 900] })).toBe('100-900')
    expect(faceKey({ weight: [700, 700], italic: true })).toBe('700-italic')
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
