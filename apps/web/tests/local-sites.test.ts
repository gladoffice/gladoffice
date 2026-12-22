// SPDX-License-Identifier: Apache-2.0
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localSiteFolder, localSites, sitePageFile } from '../config/local-sites'

const REPO = resolve(__dirname, '..', '..', '..')
const WRANGLER_FILES = [
  'wrangler.toml',
  'wrangler.styles.toml',
  'wrangler.help.toml',
  'wrangler.docs.toml',
]

describe('local sites', () => {
  it('the local servers answer the style, Help and docs paths from dist-styles, dist-help and dist-docs', () => {
    const root = mkdtempSync(join(tmpdir(), 'sites-'))
    for (const file of WRANGLER_FILES) cpSync(join(REPO, file), join(root, file))
    const site = (dir: string, files: Record<string, string>) => {
      for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(root, dir, path, '..'), { recursive: true })
        writeFileSync(join(root, dir, path), text)
      }
    }
    // without the builds, every path stays the app's
    expect(localSiteFolder(root, '/zh/styles/')).toBeUndefined()
    expect(localSiteFolder(root, '/help/apps/pdf')).toBeUndefined()
    site('dist-styles', {
      _headers: '/*\n  X-A: b\n',
      'styles/index.html': 'home',
      'styles/404.html': 'missing',
      'zh/styles/shoujo.html': 'shoujo',
      'zh/styles/404.html': 'missing zh',
      'sitemap-styles-zh.xml': '<urlset/>',
    })
    site('dist-help', {
      _headers: '/*\n  X-A: b\n',
      '404.html': 'missing',
      'help.html': 'hub',
      'help/apps/pdf.html': 'pdf',
      'de/help/conversions/docx-to-pdf.html': 'convert',
    })
    site('dist-docs', {
      _headers: '/*\n  X-A: b\n',
      '404.html': 'missing',
      'docs.html': 'home',
      'docs/cli.html': 'cli',
    })
    const styles = join(root, 'dist-styles')
    const help = join(root, 'dist-help')
    const docs = join(root, 'dist-docs')
    for (const path of ['/styles', '/zh/styles/shoujo', '/sitemap-styles-zh.xml'])
      expect(localSiteFolder(root, path), path).toBe(styles)
    for (const path of [
      '/help',
      '/help/conversions',
      '/help/apps/pdf',
      '/de/help',
      '/de/help/conversions/docx-to-pdf',
      '/help/_assets/a.css',
      '/sitemap-help-en.xml',
    ])
      expect(localSiteFolder(root, path), path).toBe(help)
    for (const path of ['/docs', '/docs/cli', '/de/docs', '/sitemap-docs-en.xml'])
      expect(localSiteFolder(root, path), path).toBe(docs)
    // the app's own paths, /convert among them: Batch convert and the converter's files, and
    // the old root addresses of the Help pages (owner, 2026-12-01)
    for (const path of [
      '/convert',
      '/de/convert/docx-to-pdf',
      '/',
      '/about',
      '/de/about',
      '/apps/pdf',
      '/knowledge',
      '/stylesheet.css',
      '/sitemap.xml',
      '/convert/writer.1/runner.html',
      '/convert/manifest.json',
      '/convert/writer.1a2b3c/',
    ])
      expect(localSiteFolder(root, path), path).toBeUndefined()

    const at = (folder: string, path: string) => {
      const found = sitePageFile(folder, path)
      // the file's path in the site, with `/` on Windows too
      return found && [found.file.slice(folder.length).replaceAll('\\', '/'), found.status]
    }
    expect(at(styles, '/styles/')).toEqual(['/styles/index.html', 200])
    expect(at(styles, '/zh/styles/shoujo')).toEqual(['/zh/styles/shoujo.html', 200])
    expect(at(styles, '/zh/styles/nothing')).toEqual(['/zh/styles/404.html', 404])
    expect(at(styles, '/sitemap-styles-zh.xml')).toEqual(['/sitemap-styles-zh.xml', 200])
    expect(at(styles, '/styles/../../etc/passwd')).toBeUndefined()
    expect(at(help, '/de/help/conversions/docx-to-pdf')).toEqual([
      '/de/help/conversions/docx-to-pdf.html',
      200,
    ])
    expect(at(help, '/help')).toEqual(['/help.html', 200])
    expect(at(help, '/de/help/apps/none')).toEqual(['/404.html', 404])
    expect(at(docs, '/docs/cli')).toEqual(['/docs/cli.html', 200])
    // a language whose docs are not delivered has no page: the docs' 404
    expect(at(docs, '/de/docs/cli')).toEqual(['/404.html', 404])
  })

  it('the local servers answer 404 and keep running when a page or _headers vanishes during a rebuild', () => {
    const root = mkdtempSync(join(tmpdir(), 'sites-'))
    for (const file of WRANGLER_FILES) cpSync(join(REPO, file), join(root, file))
    const help = join(root, 'dist-help')
    mkdirSync(join(help, 'help', 'apps'), { recursive: true })
    writeFileSync(join(help, '_headers'), '/*\n  X-A: b\n')
    writeFileSync(join(help, 'help', 'apps', 'pdf.html'), 'pdf')
    writeFileSync(join(help, 'help', 'apps', 'gone.html'), 'gone')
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
    expect(request('/help/apps/pdf').statusCode).toBe(200)
    expect(request('/help/apps/pdf').headers['X-A']).toBe('b')
    // a page the lookup finds but that cannot be read any more (removed mid-request); chmod
    // cannot take the read right away on Windows, nor from root
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      chmodSync(join(help, 'help', 'apps', 'gone.html'), 0)
      expect(request('/help/apps/gone').statusCode).toBe(404)
    }
    // a page removed outright, and _headers removed mid-rebuild: the path is the app's until
    // the new build writes _headers again (a vanished _headers mid-request has no rules:
    // static-headers.test.ts), never a crash
    rmSync(join(help, 'help', 'apps', 'gone.html'), { force: true })
    expect(request('/help/apps/gone').statusCode).toBe(404)
    rmSync(join(help, '_headers'))
    expect(request('/help/apps/pdf').statusCode).toBe(-1)
    writeFileSync(join(help, '_headers'), '/*\n  X-A: c\n')
    expect(request('/help/apps/pdf').headers['X-A']).toBe('c')
    rmSync(root, { recursive: true, force: true })
  })
})
