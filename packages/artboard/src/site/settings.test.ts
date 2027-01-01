// SPDX-License-Identifier: Apache-2.0
// Website settings (docs/spec/editors/website-app.md, Website settings).
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument, createImage, createPage } from '../utils/factory'
import { applyDesignOps } from '../agent/design-ops'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { buildHtmlFiles } from '../export/html/bundle'
import { cleanSite, siteAddress } from './settings'

const PNG = `data:image/png;base64,${btoa('share-bytes')}`
const ICO = `data:image/x-icon;base64,${btoa('icon-bytes')}`
const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`

function site(): ArtboardDocument {
  const d = createDocument({ width: 1440, height: 900, name: 'Bakery' })
  d.kind = 'site'
  d.pages.push(createPage())
  d.pages[0]!.name = 'Home'
  d.pages[1]!.name = 'Menu'
  d.pages[0]!.elements.push(createImage({ id: 'hero', src: PNG }))
  return d
}
const run = (d: ArtboardDocument, ops: unknown[]) => {
  const out = applyDesignOps(d, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  return out.doc
}

describe('website settings', () => {
  it('cleanSite keeps well-formed settings and drops the rest', () => {
    expect(
      cleanSite({
        title: '  Corner   Bakery ',
        description: 'x'.repeat(400),
        shareImage: 'https://example.com/a.png',
        favicon: ICO,
        lang: 'pt-BR',
        keywords: 'bread',
      }),
    ).toEqual({ title: 'Corner Bakery', description: 'x'.repeat(300), favicon: ICO, lang: 'pt-BR' })
    expect(cleanSite({ title: ' ', lang: 'not a tag' })).toBeUndefined()
    const publish = { account: 'a'.repeat(32), name: 'bakery' }
    const address = 'https://bakery.home.workers.dev'
    expect(cleanSite({ publish: { cloudflare: { ...publish, address, token: 'x' } } })).toEqual({
      publish: { cloudflare: { ...publish, address } },
    })
    expect(cleanSite({ publish: { cloudflare: { ...publish, address: 'javascript:0' } } })).toEqual(
      {
        publish: { cloudflare: publish },
      },
    )
    const github = { repository: 'ada/bakery', branch: 'main', folder: 'web', astro: true }
    expect(
      cleanSite({
        publish: { github: { ...github, actions: 'yes', token: 'x' }, cloudflare: publish },
      }),
    ).toEqual({ publish: { github, cloudflare: publish } })
    expect(cleanSite({ publish: { github: { ...github, folder: '../x' } } })).toEqual({
      publish: { github: { repository: 'ada/bakery', branch: 'main', astro: true } },
    })
    expect(cleanSite({ publish: { github: { repository: 'ada' } } })).toBeUndefined()
    // a project chosen for a website that is not published yet
    expect(cleanSite({ publish: { github: { repository: '', hugo: true } } })).toEqual({
      publish: { github: { repository: '', hugo: true } },
    })
    expect(cleanSite({ publish: { github: { repository: '' } } })).toBeUndefined()
    for (const bad of [{ ...publish, name: '../x' }, { ...publish, account: 'me' }, 'x', null])
      expect(cleanSite({ publish: { cloudflare: bad } })).toBeUndefined()
  })

  it('a site address is an http(s) address that ends in a slash', () => {
    expect(siteAddress(' https://Example.com ')).toBe('https://example.com/')
    expect(siteAddress('https://example.com/bakery//')).toBe('https://example.com/bakery/')
    expect(siteAddress('http://localhost:8080/shop')).toBe('http://localhost:8080/shop/')
    for (const bad of [
      'example.com',
      'ftp://example.com',
      'https://a@example.com',
      'https://example.com/?x=1',
      'https://example.com/#top',
    ])
      expect(siteAddress(bad), bad).toBeNull()
    expect(cleanSite({ url: 'https://example.com/a?b=1' })).toBeUndefined()
  })

  it('with a site address the head links are absolute, with og:url and a canonical link', () => {
    const d = site()
    d.site = {
      title: 'Corner Bakery',
      shareImage: PNG,
      favicon: ICO,
      url: 'https://example.com/bakery/',
    }
    const files = buildHtmlFiles(d, 'site')
    const home = files.get('index.html') as string
    expect(home).toContain(
      '<meta property="og:image" content="https://example.com/bakery/share.png">',
    )
    expect(home).toContain('<meta property="og:url" content="https://example.com/bakery/">')
    expect(home).toContain('<link rel="icon" href="https://example.com/bakery/favicon.ico">')
    expect(home).toContain('<link rel="canonical" href="https://example.com/bakery/">')
    const other = [...files.keys()].find((k) => k.endsWith('.html') && k !== 'index.html')!
    expect(files.get(other) as string).toContain(
      `<link rel="canonical" href="https://example.com/bakery/${other}">`,
    )
    // without one: relative, no og:url, no canonical
    delete d.site.url
    const plain = buildHtmlFiles(d, 'site').get('index.html') as string
    expect(plain).toContain('<meta property="og:image" content="share.png">')
    expect(plain).not.toContain('og:url')
    expect(plain).not.toContain('canonical')
  })

  it('setSiteSettings writes the settings and refuses a malformed language', () => {
    let d = run(site(), [
      {
        op: 'setSiteSettings',
        title: 'Corner Bakery',
        description: 'Fresh bread every morning.',
        shareImage: { image: 'hero' },
        favicon: { src: SVG },
        lang: 'fr',
        url: 'https://example.com',
      },
    ])
    expect(d.site).toEqual({
      title: 'Corner Bakery',
      description: 'Fresh bread every morning.',
      shareImage: PNG,
      favicon: SVG,
      lang: 'fr',
      url: 'https://example.com/',
    })
    d = run(d, [{ op: 'setSiteSettings', shareImage: null, lang: null, url: null }])
    expect(d.site).toEqual({
      title: 'Corner Bakery',
      description: 'Fresh bread every morning.',
      favicon: SVG,
    })
    const bad = applyDesignOps(site(), [{ op: 'setSiteSettings', lang: 'French' }])
    expect('failure' in bad && bad.failure.error).toMatch(/language tag/)
    const badUrl = applyDesignOps(site(), [{ op: 'setSiteSettings', url: 'example.com' }])
    expect('failure' in badUrl && badUrl.failure.error).toMatch(/https or http/)
  })

  it('site settings survive a .glad round trip', () => {
    const d = site()
    d.site = { title: 'Corner Bakery', favicon: ICO, lang: 'fr' }
    expect(parseGladOfficeFile(serializeDoc(d)).site).toEqual(d.site)
    const raw = JSON.parse(serializeDoc(d))
    raw.site = { favicon: 'javascript:alert(1)', lang: 3 }
    expect(parseGladOfficeFile(JSON.stringify(raw)).site).toBeUndefined()
  })

  it('the exported site carries its title, description, share picture, favicon and language', () => {
    const d = site()
    d.site = {
      title: 'Corner Bakery',
      description: 'Fresh bread & cakes.',
      shareImage: PNG,
      favicon: ICO,
      lang: 'fr',
    }
    const files = buildHtmlFiles(d, 'site')
    const home = files.get('index.html') as string
    expect(home).toContain('<html lang="fr"')
    expect(home).toContain('<title>Home – Corner Bakery</title>')
    expect(home).toContain('<meta name="description" content="Fresh bread &amp; cakes.">')
    expect(home).toContain('<meta property="og:title" content="Home – Corner Bakery">')
    expect(home).toContain('<meta property="og:image" content="share.png">')
    expect(home).toContain('<meta name="twitter:card" content="summary_large_image">')
    expect(home).toContain('<link rel="icon" href="favicon.ico">')
    expect(new TextDecoder().decode(files.get('share.png') as Uint8Array)).toBe('share-bytes')
    expect(files.get('favicon.ico')).toBeInstanceOf(Uint8Array)
    // a design's export takes none of it
    const design = { ...d, kind: 'design' as const }
    const page = buildHtmlFiles(design, 'design').get('index.html') as string
    expect(page).not.toContain('og:title')
  })

  it('an SVG favicon or share picture is never a file of the exported site', () => {
    const d = site()
    const evil = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')}`
    d.site = { title: 'Corner Bakery', shareImage: evil, favicon: evil }
    for (const url of [undefined, 'https://example.com/']) {
      if (url) d.site.url = url
      const files = buildHtmlFiles(d, 'site')
      expect([...files.keys()].filter((name) => name.endsWith('.svg'))).toEqual([])
      const home = files.get('index.html') as string
      // the favicon stays a data URL, where its script never runs; no social site draws an SVG
      expect(home).toContain(`<link rel="icon" href="${evil}">`)
      expect(home).not.toContain('og:image')
      expect(home).toContain('<meta name="twitter:card" content="summary">')
    }
  })

  it('a post is an Open Graph article with its publication day', () => {
    const d = site()
    d.pages[1]!.role = 'article'
    d.pages[1]!.post = { date: '2026-11-20' }
    const files = buildHtmlFiles(d, 'site')
    const post = files.get('blog/menu/index.html') as string
    expect(post).toContain('<meta property="og:type" content="article">')
    expect(post).toContain('<meta property="article:published_time" content="2026-11-20">')
    const home = files.get('index.html') as string
    expect(home).toContain('<meta property="og:type" content="website">')
    expect(home).not.toContain('article:published_time')
  })
})
