// SPDX-License-Identifier: Apache-2.0
// Website settings (docs/spec/editors/website-app.md, Website settings).
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument } from '../types'
import { createDocument, createImage, createPage } from '../utils/factory'
import { applyDesignOps } from '../agent/design-ops'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { buildHtmlFiles } from '../export/html/bundle'
import { cleanSite } from './settings'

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
      },
    ])
    expect(d.site).toEqual({
      title: 'Corner Bakery',
      description: 'Fresh bread every morning.',
      shareImage: PNG,
      favicon: SVG,
      lang: 'fr',
    })
    d = run(d, [{ op: 'setSiteSettings', shareImage: null, lang: null }])
    expect(d.site).toEqual({
      title: 'Corner Bakery',
      description: 'Fresh bread every morning.',
      favicon: SVG,
    })
    const bad = applyDesignOps(site(), [{ op: 'setSiteSettings', lang: 'French' }])
    expect('failure' in bad && bad.failure.error).toMatch(/language tag/)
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
})
