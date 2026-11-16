// SPDX-License-Identifier: Apache-2.0
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localSiteFolder, localSites, sitePageFile } from '../config/local-sites'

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
      'de/conversions/docx-to-pdf.html': 'convert',
    })
    const styles = join(root, 'dist-styles')
    const knowledge = join(root, 'dist-knowledge')
    for (const path of ['/styles', '/styles/zh/shoujo', '/sitemap-styles-zh.xml'])
      expect(localSiteFolder(root, path), path).toBe(styles)
    for (const path of [
      '/knowledge',
      '/conversions',
      '/apps/pdf',
      '/apps/slides',
      '/formats/odt',
      '/de/apps/pdf',
      '/de/conversions/docx-to-pdf',
      '/_knowledge/a.css',
      '/sitemap-knowledge-en.xml',
    ])
      expect(localSiteFolder(root, path), path).toBe(knowledge)
    // the app's own paths, /convert among them: Batch convert and the converter's files (the
    // Knowledge site's conversions are under /conversions)
    for (const path of [
      '/convert',
      '/de/convert/docx-to-pdf',
      '/',
      '/about',
      '/stylesheet.css',
      '/sitemap.xml',
      '/convert/writer.1/runner.html',
      '/convert/manifest.json',
      '/convert/writer.1a2b3c/',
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
    expect(at(knowledge, '/de/conversions/docx-to-pdf')).toEqual([
      '/de/conversions/docx-to-pdf.html',
      200,
    ])
    expect(at(knowledge, '/apps/none')).toBeUndefined()
  })

  it('the local servers answer 404 and keep running when a page or _headers vanishes during a rebuild', () => {
    const root = mkdtempSync(join(tmpdir(), 'sites-'))
    for (const file of ['wrangler.toml', 'wrangler.styles.toml', 'wrangler.knowledge.toml'])
      cpSync(join(REPO, file), join(root, file))
    const knowledge = join(root, 'dist-knowledge')
    mkdirSync(join(knowledge, 'apps'), { recursive: true })
    writeFileSync(join(knowledge, '_headers'), '/*\n  X-A: b\n')
    writeFileSync(join(knowledge, 'apps', 'pdf.html'), 'pdf')
    writeFileSync(join(knowledge, 'apps', 'gone.html'), 'gone')
    let handler: ((req: unknown, res: unknown, next: () => void) => void) | undefined
    const plugin = localSites(root) as unknown as {
      configurePreviewServer: (server: unknown) => void
    }
    plugin.configurePreviewServer({ middlewares: { use: (fn: typeof handler) => (handler = fn) } })
    const request = (url: string) => {
      const res = {
        statusCode: 200,
        headers: {} as Record<string, unknown>,
        body: undefined as unknown,
        setHeader(name: string, value: unknown) {
          this.headers[name] = value
        },
        end(body?: unknown) {
          this.body = body
        },
      }
      handler!({ url, method: 'GET', headers: {} }, res, () => (res.statusCode = -1))
      return res
    }
    expect(request('/apps/pdf').statusCode).toBe(200)
    expect(request('/apps/pdf').headers['X-A']).toBe('b')
    // a page the lookup finds but that cannot be read any more (removed mid-request)
    chmodSync(join(knowledge, 'apps', 'gone.html'), 0)
    expect(request('/apps/gone').statusCode).toBe(404)
    // a page removed outright, and _headers removed mid-rebuild: the path is the app's until
    // the new build writes _headers again (a vanished _headers mid-request has no rules:
    // static-headers.test.ts), never a crash
    rmSync(join(knowledge, 'apps', 'gone.html'), { force: true })
    expect(request('/apps/gone').statusCode).toBe(404)
    rmSync(join(knowledge, '_headers'))
    expect(request('/apps/pdf').statusCode).toBe(-1)
    writeFileSync(join(knowledge, '_headers'), '/*\n  X-A: c\n')
    expect(request('/apps/pdf').headers['X-A']).toBe('c')
    rmSync(root, { recursive: true, force: true })
  })
})
