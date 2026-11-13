// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localSiteFolder, sitePageFile } from '../config/local-sites'

const REPO = resolve(__dirname, '..', '..', '..')

describe('local sites', () => {
  it('the local servers answer the style and Knowledge paths from dist-styles and dist-knowledge', () => {
    const root = mkdtempSync(join(tmpdir(), 'sites-'))
    for (const file of ['wrangler.toml', 'wrangler.styles.toml', 'wrangler.knowledge.toml'])
      cpSync(join(REPO, file), join(root, file))
    const site = (dir: string, files: Record<string, string>) => {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(root, dir, path, '..'), { recursive: true })
        writeFileSync(join(root, dir, path), text)
      }
    }
    // without the builds, every path stays the app's
    expect(localSiteFolder(root, '/styles/zh/')).toBeUndefined()
    expect(localSiteFolder(root, '/apps/pdf')).toBeUndefined()
    site('dist-styles', {
      _headers: '/*\n  X-A: b\n',
      'styles/index.html': 'home',
      'styles/404.html': 'missing',
      'styles/zh/shoujo.html': 'shoujo',
      'sitemap-styles-zh.xml': '<urlset/>',
    })
    site('dist-knowledge', {
      _headers: '/*\n  X-A: b\n',
      'knowledge.html': 'hub',
      'apps/pdf.html': 'pdf',
      'de/convert/docx-to-pdf.html': 'convert',
    })
    const styles = join(root, 'dist-styles')
    const knowledge = join(root, 'dist-knowledge')
    for (const path of ['/styles', '/styles/zh/shoujo', '/sitemap-styles-zh.xml'])
      expect(localSiteFolder(root, path), path).toBe(styles)
    for (const path of ['/knowledge', '/apps/pdf', '/de/convert/docx-to-pdf', '/_knowledge/a.css'])
      expect(localSiteFolder(root, path), path).toBe(knowledge)
    // the app's own paths, its converter files under /convert/ among them
    for (const path of [
      '/',
      '/about',
      '/stylesheet.css',
      '/sitemap.xml',
      '/convert/writer.1/runner.html',
    ])
      expect(localSiteFolder(root, path), path).toBeUndefined()

    const at = (folder: string, path: string) => {
      const found = sitePageFile(folder, path)
      return found && [found.file.slice(folder.length), found.status]
    }
    expect(at(styles, '/styles/')).toEqual(['/styles/index.html', 200])
    expect(at(styles, '/styles/zh/shoujo')).toEqual(['/styles/zh/shoujo.html', 200])
    expect(at(styles, '/styles/zh/nothing')).toEqual(['/styles/404.html', 404])
    expect(at(styles, '/sitemap-styles-zh.xml')).toEqual(['/sitemap-styles-zh.xml', 200])
    expect(at(styles, '/styles/../../etc/passwd')).toBeUndefined()
    expect(at(knowledge, '/de/convert/docx-to-pdf')).toEqual(['/de/convert/docx-to-pdf.html', 200])
    expect(at(knowledge, '/apps/none')).toBeUndefined()
  })
})
