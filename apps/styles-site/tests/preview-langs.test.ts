// SPDX-License-Identifier: Apache-2.0
// The live preview in each of its languages (docs/spec/styles-site.md, Languages of the
// preview, Renders, Build and hosting).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { readFamilies, readerTranslation } from '@gladoffice/templates/build-translations'
import { applyTranslation } from '@gladoffice/templates/translations-core'
import { previewVariants, renderHash } from '../scripts/preview-jobs.mjs'
import {
  defaultPreviewLang,
  migratePreviewCache,
  previewCacheFile,
  previewCsp,
  previewLangs,
  previewOutFile,
  previewSiteHeaders,
  previewSrc,
} from '../src/lib/preview.mjs'

const tmp = mkdtempSync(join(tmpdir(), 'styles-preview-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

it("the preview's languages are its own and its listed translations, original first", () => {
  expect(previewLangs({ lang: 'fr', tr: ['ko', 'zh-TW', 'en', 'zh', 'ja', 'es'] })).toEqual([
    'fr',
    'en',
    'zh',
    'zh-TW',
    'es',
    'ja',
    'ko',
  ])
  expect(previewLangs({ lang: 'th', tr: ['en'] })).toEqual(['th', 'en'])
  expect(previewLangs({ lang: 'en' })).toEqual(['en'])
  // only the reader languages the app translates into
  expect(previewLangs({ lang: 'en', tr: ['de', 'fr'] })).toEqual(['en', 'fr'])
  // a template of undetermined language still has its own text
  expect(previewLangs({ lang: 'und', tr: ['en'] })).toEqual(['und', 'en'])
})

it('the page shows its own language, else the original', () => {
  const langs = ['fr', 'en', 'zh', 'zh-TW', 'ja']
  expect(defaultPreviewLang(langs, 'zh-TW')).toBe('zh-TW')
  expect(defaultPreviewLang(langs, 'fr')).toBe('fr')
  // what Use opens: the app has no German translation either, so it loads the original
  expect(defaultPreviewLang(langs, 'de')).toBe('fr')
  expect(defaultPreviewLang(['und', 'en'], 'de')).toBe('und')
  expect(defaultPreviewLang(['de', 'en', 'fr'], 'de')).toBe('de')
  expect(defaultPreviewLang(['ja', 'ko'], 'pt')).toBe('ja')
})

describe('per-language renders', () => {
  const root = join(tmp, 'templates-root')
  const id = 'website-test-g1'
  const template = {
    id,
    name: 'Test site',
    width: 1440,
    height: 900,
    pages: [
      {
        id: 'p1',
        elements: [
          { type: 'text', id: 'a', text: 'Hello world', fontFamily: 'Inter', fontSize: 40 },
          {
            type: 'group',
            id: 'g',
            children: [{ type: 'text', id: 'b', text: 'Simple words', fontFamily: 'Inter' }],
          },
        ],
      },
    ],
  }
  const meta = { id, lang: 'en', tr: ['fr', 'zh', 'zh-TW'] }
  const write = (path: string, value: unknown) => {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, JSON.stringify(value))
  }
  write(join(root, 'templates', `${id}.json`), template)
  write(join(root, 'translations', 'fr', `${id}.json`), {
    texts: { 'p1/a': 'Bonjour le monde', 'p1/b': 'Des mots simples' },
    sizes: { 'p1/a': 36 },
  })
  write(join(root, 'translations', 'zh', `${id}.json`), {
    texts: { 'p1/a': '简体中文网站', 'p1/b': '简单的话' },
  })
  const hashes = async () =>
    Object.fromEntries((await previewVariants(meta, { root })).map((v) => [v.lang, v.hash]))

  it('a preview in a language is the template as the app opens it in that language', async () => {
    const variants = await previewVariants(meta, { root })
    expect(variants.map((v) => v.lang)).toEqual(['en', 'fr', 'zh', 'zh-TW'])
    const original = variants[0]!
    expect(original.doc()).toEqual(template)
    expect(original.uiLang).toBe('en')
    // the original's key is the template's alone, as before per-language previews
    expect(original.hash).toBe(renderHash(readFileSync(join(root, 'templates', `${id}.json`))))
    for (const v of variants.slice(1)) {
      const tr = await readerTranslation(template, v.lang, root)
      expect(v.doc(), v.lang).toEqual(applyTranslation(template, tr!, v.lang, readFamilies()))
      expect(v.uiLang).toBe(v.lang)
    }
    const fr = variants[1]!.doc()
    expect(fr.pages[0].elements[0]).toMatchObject({ text: 'Bonjour le monde', fontSize: 36 })
    expect(fr.pages[0].elements[1].children[0].text).toBe('Des mots simples')
    expect(fr.lang).toBe('fr')
    // zh-TW is generated from zh, with a Traditional family
    const tw = variants[3]!.doc().pages[0].elements[0]
    expect(tw.text).toBe('簡體中文網站')
    expect(tw.fontFamily).not.toBe('Inter')
  })

  it('a changed translation redoes only the previews that use it', async () => {
    const before = await hashes()
    write(join(root, 'translations', 'fr', `${id}.json`), {
      texts: { 'p1/a': 'Salut le monde', 'p1/b': 'Des mots simples' },
    })
    const fr = await hashes()
    expect(fr.fr).not.toBe(before.fr)
    for (const lang of ['en', 'zh', 'zh-TW']) expect(fr[lang], lang).toBe(before[lang])
    write(join(root, 'translations', 'zh', `${id}.json`), {
      texts: { 'p1/a': '简体中文页面', 'p1/b': '简单的话' },
    })
    const zh = await hashes()
    expect(zh.zh).not.toBe(fr.zh)
    expect(zh['zh-TW']).not.toBe(fr['zh-TW'])
    for (const lang of ['en', 'fr']) expect(zh[lang], lang).toBe(fr[lang])
    // zh-TW's own sizes change only zh-TW
    write(join(root, 'translations', 'zh-TW', `${id}.json`), { sizes: { 'p1/a': 30 } })
    const tw = await hashes()
    expect(tw['zh-TW']).not.toBe(zh['zh-TW'])
    expect(tw.zh).toBe(zh.zh)
    // the template itself redoes them all
    write(join(root, 'templates', `${id}.json`), { ...template, name: 'Renamed' })
    const all = await hashes()
    for (const lang of ['en', 'fr', 'zh', 'zh-TW']) expect(all[lang], lang).not.toBe(tw[lang])
  })

  it('a listed translation without its file is left out, as the app shows the original', async () => {
    const variants = await previewVariants({ ...meta, tr: ['fr', 'ko'] }, { root })
    expect(variants.map((v) => v.lang)).toEqual(['en', 'fr'])
  })
})

it("an old preview cache moves to the original's language folder", () => {
  const cache = join(tmp, 'cache')
  write(join(cache, 'previews', 'site-a', 'index.html'), '<html>a</html>')
  write(join(cache, 'previews', 'site-b', 'fr', 'index.html'), '<html>b</html>')
  const manifest: Record<string, string> = { 'preview:site-a': 'h1', 'thumb:site-a': 't1' }
  const originalOf = (id: string) => (id === 'site-a' ? 'ja' : 'fr')
  expect(migratePreviewCache(cache, manifest, originalOf)).toBe(1)
  expect(existsSync(join(cache, 'previews', 'site-a', 'index.html'))).toBe(false)
  expect(readFileSync(previewCacheFile(cache, 'site-a', 'ja'), 'utf8')).toBe('<html>a</html>')
  expect(manifest).toEqual({ 'preview:site-a:ja': 'h1', 'thumb:site-a': 't1' })
  expect(migratePreviewCache(cache, manifest, originalOf)).toBe(0)
  expect(readFileSync(previewCacheFile(cache, 'site-b', 'fr'), 'utf8')).toBe('<html>b</html>')

  function write(path: string, text: string) {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, text)
  }
})

it('the previews go to their own site when it is set, else under preview/', () => {
  const repo = '/repo'
  expect(previewOutFile(repo, undefined, 'zh-TW', 'website-x')).toBe(
    join(repo, 'dist-styles', 'styles', 'preview', 'zh-TW', 'website-x.html'),
  )
  expect(previewOutFile(repo, 'https://preview0.gladoffice.com/', 'ja', 'website-x')).toBe(
    join(repo, 'dist-styles-preview', 'ja', 'website-x.html'),
  )
  expect(previewSrc(undefined, 'fr', 'website-x')).toBe('/styles/preview/fr/website-x.html')
  expect(previewSrc('https://preview0.gladoffice.com', 'fr', 'website-x')).toBe(
    'https://preview0.gladoffice.com/fr/website-x.html',
  )
})

it("the preview site's policy lets only the main site frame it", () => {
  const csp = previewCsp({
    pictureOrigins: ['https://img0.gladoffice.com', 'https://img1.gladoffice.com'],
    fontOrigins: ['https://font0.gladoffice.com'],
    ancestors: ['https://gladoffice.com'],
  })
  expect(csp).toContain("default-src 'none'")
  expect(csp).toContain(
    "img-src 'self' data: blob: https://img0.gladoffice.com https://img1.gladoffice.com",
  )
  expect(csp).toContain("font-src 'self' data: https://font0.gladoffice.com")
  expect(csp).toMatch(/frame-ancestors https:\/\/gladoffice\.com$/)
  expect(previewCsp({ pictureOrigins: [], fontOrigins: [], ancestors: [] })).toMatch(
    /frame-ancestors 'self'$/,
  )
  const headers = previewSiteHeaders(csp)
  expect(headers.split('\n')[0]).toBe('/*')
  expect(headers).toContain(`  Content-Security-Policy: ${csp}`)
  expect(headers).toContain('  X-Content-Type-Options: nosniff')
})
