// SPDX-License-Identifier: Apache-2.0
// docs/spec/architecture.md, Templates: what the build writes for the template site.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'
import {
  allowTemplateImages,
  templateSiteBase,
  writeTemplateFiles,
  writeTemplateSite,
} from '../config/template-site'

describe('template site build', () => {
  it('ends the template site address with one slash', () => {
    expect(templateSiteBase('https://tmpl0.gladoffice.com')).toBe('https://tmpl0.gladoffice.com/')
    expect(templateSiteBase('https://tmpl0.gladoffice.com//')).toBe('https://tmpl0.gladoffice.com/')
    expect(templateSiteBase('http://127.0.0.1:4175/')).toBe('http://127.0.0.1:4175/')
  })

  it('lets the main site show pictures from the template origin only', () => {
    const csp = "default-src 'self'; img-src 'self' data: blob:; media-src 'self'"
    expect(allowTemplateImages(csp, 'https://tmpl0.gladoffice.com/')).toBe(
      "default-src 'self'; img-src 'self' data: blob: https://tmpl0.gladoffice.com; media-src 'self'",
    )
    expect(() =>
      allowTemplateImages("default-src 'self'", 'https://tmpl0.gladoffice.com/'),
    ).toThrow()
  })

  it('writes every template, every picture and public headers', () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-template-site-'))
    const pkg = join(root, 'templates')
    mkdirSync(join(pkg, 'templates'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'catalog'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'search'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'layout'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'library'), { recursive: true })
    mkdirSync(join(pkg, 'assets', 'img'), { recursive: true })
    writeFileSync(join(pkg, 'templates', 'a.json'), '{}')
    writeFileSync(join(pkg, 'templates', 'b.json'), '{}')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    const out = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, out)).toBe(4)
    expect(readdirSync(out).sort()).toEqual([
      '_headers',
      'a.json',
      'b.json',
      'catalog',
      'img',
      'layout',
      'library',
      'search',
    ])
    const headers = headersForPath(
      parseStaticHeaders(readFileSync(join(out, '_headers'), 'utf8')),
      '/a.json',
    )
    expect(headers['Access-Control-Allow-Origin']).toBe('*')
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-site')
  })

  it('writes the translation shards (template-semantics.md, Translations)', () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-template-site-'))
    const pkg = join(root, 'templates')
    mkdirSync(join(pkg, 'templates'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'catalog'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'search'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'layout'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'library'), { recursive: true })
    mkdirSync(join(pkg, 'assets', 'img'), { recursive: true })
    mkdirSync(join(pkg, 'generated', 'translations', 'fr'), { recursive: true })
    writeFileSync(join(pkg, 'generated', 'translations', 'fr', 'a3.json'), '{}')
    const out = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, out)).toBe(2)
    expect(readdirSync(join(out, 'translations', 'fr'))).toEqual(['a3.json'])
  })

  it("writes the main site's templates folder without headers of its own", () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-template-site-'))
    const pkg = join(root, 'templates')
    mkdirSync(join(pkg, 'templates'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'catalog'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'search'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'layout'), { recursive: true })
    mkdirSync(join(pkg, 'src', 'library'), { recursive: true })
    mkdirSync(join(pkg, 'assets', 'img'), { recursive: true })
    mkdirSync(join(pkg, 'generated', 'translations', 'fr'), { recursive: true })
    writeFileSync(join(pkg, 'templates', 'a.json'), '{}')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    writeFileSync(join(pkg, 'generated', 'translations', 'fr', 'a3.json'), '{}')
    const out = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, out)).toBe(3)
    expect(readdirSync(out).sort()).toEqual([
      'a.json',
      'catalog',
      'img',
      'layout',
      'library',
      'search',
      'translations',
    ])
  })

  it('writes picture thumbnails with the template files', () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-template-site-'))
    const pkg = join(root, 'templates')
    for (const folder of [
      'templates',
      'src/catalog',
      'src/search',
      'src/layout',
      'src/library',
      'assets/img/thumb',
    ])
      mkdirSync(join(pkg, folder), { recursive: true })
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    writeFileSync(join(pkg, 'assets', 'img', 'thumb', 'sea.webp'), 't')
    const own = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, own)).toBe(2)
    expect(readdirSync(join(own, 'img')).sort()).toEqual(['sea.webp', 'thumb'])
    expect(readFileSync(join(own, 'img', 'thumb', 'sea.webp'), 'utf8')).toBe('t')
    const site = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, site)).toBe(3)
    expect(readdirSync(join(site, 'img', 'thumb'))).toEqual(['sea.webp'])
  })

  it('writes the template files without pictures when a picture site serves them', () => {
    const root = mkdtempSync(join(tmpdir(), 'gladoffice-template-site-'))
    const pkg = join(root, 'templates')
    for (const folder of [
      'templates',
      'src/catalog',
      'src/search',
      'src/layout',
      'src/library',
      'assets/img',
    ])
      mkdirSync(join(pkg, folder), { recursive: true })
    writeFileSync(join(pkg, 'templates', 'a.json'), '{}')
    writeFileSync(join(pkg, 'assets', 'img', 'sea.webp'), 'x')
    const site = join(root, 'dist-tmpl')
    expect(writeTemplateSite(pkg, site, { pictures: false })).toBe(2)
    expect(readdirSync(site).sort()).toEqual([
      '_headers',
      'a.json',
      'catalog',
      'layout',
      'library',
      'search',
    ])
    const own = join(root, 'dist', 'templates')
    expect(writeTemplateFiles(pkg, own, { pictures: false })).toBe(1)
    expect(readdirSync(own).sort()).toEqual(['a.json', 'catalog', 'layout', 'library', 'search'])
  })
})

it('writes category catalogues, search data, layout features and the picture index in either build mode', () => {
  const root = mkdtempSync(join(tmpdir(), 'gladoffice-catalog-site-'))
  const pkg = join(root, 'package')
  for (const folder of [
    'templates',
    'assets/img',
    'src/catalog',
    'src/search',
    'src/layout',
    'src/library',
  ])
    mkdirSync(join(pkg, folder), { recursive: true })
  writeFileSync(join(pkg, 'src/catalog/poster.json'), '[{"id":"poster-a"}]')
  writeFileSync(join(pkg, 'src/search/poster.json'), '{"extras":{"poster-a":{"x":"Hello"}}}')
  writeFileSync(join(pkg, 'src/layout/poster.json'), '{"poster-a":[4,80,0,0.4,0.3,0.2]}')
  writeFileSync(join(pkg, 'src/library/index.json'), '{"version":1}')
  for (const [name, write] of [
    ['local', writeTemplateFiles],
    ['site', writeTemplateSite],
  ] as const) {
    const out = join(root, name)
    write(pkg, out)
    expect(JSON.parse(readFileSync(join(out, 'catalog/poster.json'), 'utf8'))).toEqual([
      { id: 'poster-a' },
    ])
    expect(
      JSON.parse(readFileSync(join(out, 'search/poster.json'), 'utf8')).extras['poster-a'].x,
    ).toBe('Hello')
    expect(JSON.parse(readFileSync(join(out, 'layout/poster.json'), 'utf8'))['poster-a']).toEqual([
      4, 80, 0, 0.4, 0.3, 0.2,
    ])
    expect(JSON.parse(readFileSync(join(out, 'library/index.json'), 'utf8'))).toEqual({
      version: 1,
    })
  }
})
