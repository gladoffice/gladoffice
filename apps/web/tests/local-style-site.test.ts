// SPDX-License-Identifier: Apache-2.0
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isStyleSitePath, stylePageFile } from '../config/local-style-site'

describe('local style site', () => {
  it('the local servers answer /styles/ and the style sitemaps from dist-styles', () => {
    expect(isStyleSitePath('/styles')).toBe(true)
    expect(isStyleSitePath('/styles/zh/shoujo')).toBe(true)
    expect(isStyleSitePath('/sitemap-styles-zh.xml')).toBe(true)
    expect(isStyleSitePath('/stylesheet.css')).toBe(false)
    expect(isStyleSitePath('/sitemap.xml')).toBe(false)
    expect(isStyleSitePath('/')).toBe(false)

    const root = mkdtempSync(join(tmpdir(), 'styles-'))
    mkdirSync(join(root, 'styles', 'zh'), { recursive: true })
    writeFileSync(join(root, 'styles', 'index.html'), 'home')
    writeFileSync(join(root, 'styles', '404.html'), 'missing')
    writeFileSync(join(root, 'styles', 'zh', 'shoujo.html'), 'shoujo')
    writeFileSync(join(root, 'sitemap-styles-zh.xml'), '<urlset/>')
    const at = (path: string) => {
      const found = stylePageFile(root, path)
      return found && [found.file.slice(root.length), found.status]
    }
    expect(at('/styles/')).toEqual(['/styles/index.html', 200])
    expect(at('/styles/zh/shoujo')).toEqual(['/styles/zh/shoujo.html', 200])
    expect(at('/styles/zh/nothing')).toEqual(['/styles/404.html', 404])
    expect(at('/sitemap-styles-zh.xml')).toEqual(['/sitemap-styles-zh.xml', 200])
    expect(at('/styles/../../etc/passwd')).toBeUndefined()
  })
})
