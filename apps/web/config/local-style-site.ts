// SPDX-License-Identifier: Apache-2.0
/**
 * The style site on the app's own local servers (docs/spec/styles-site.md, Local review): the
 * dev server and `vite preview` answer `/styles/…` and the style sitemaps from `dist-styles/`,
 * as the host answers them after a deploy, so one port shows both sites. Nothing is copied;
 * without a style-site build the paths stay the app's.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import type { Connect, Plugin } from 'vite'
import { headersForPath, staticHeadersFile } from './static-headers'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/** whether a path belongs to the style site: `/styles`, `/styles/…` or a style sitemap */
export function isStyleSitePath(pathname: string): boolean {
  return (
    pathname === '/styles' ||
    pathname.startsWith('/styles/') ||
    /^\/sitemap-styles-[^/]+\.xml$/.test(pathname)
  )
}

/**
 * The file a style-site path is served from, as Cloudflare Pages finds it: the file itself,
 * `<path>.html`, `<path>/index.html`, else the nearest `404.html` up the path.
 */
export function stylePageFile(
  root: string,
  pathname: string,
): { file: string; status: number } | undefined {
  const file = resolve(root, `.${pathname}`)
  if (file !== root && !file.startsWith(root + sep)) return undefined
  if (isFile(file)) return { file, status: 200 }
  for (const candidate of [`${file}.html`, resolve(file, 'index.html')])
    if (isFile(candidate)) return { file: candidate, status: 200 }
  for (let dir = resolve(file, '..'); dir.startsWith(root); dir = resolve(dir, '..')) {
    if (isFile(resolve(dir, '404.html'))) return { file: resolve(dir, '404.html'), status: 404 }
    if (dir === root) break
  }
  return undefined
}

function styleSiteMiddleware(root: string): Connect.NextHandleFunction {
  const rules = staticHeadersFile(resolve(root, '_headers'))
  return (request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
    if (!isStyleSitePath(pathname) || !existsSync(resolve(root, 'styles'))) return next()
    const found = stylePageFile(root, pathname)
    for (const [name, value] of Object.entries(headersForPath(rules(), pathname)))
      response.setHeader(name, value)
    if (!found) {
      response.statusCode = 404
      response.end()
      return
    }
    const body = readFileSync(found.file)
    const etag = `"${createHash('sha1').update(body).digest('hex')}"`
    response.setHeader('ETag', etag)
    response.setHeader('Content-Type', TYPES[extname(found.file)] ?? 'application/octet-stream')
    if (request.headers['if-none-match'] === etag) {
      response.statusCode = 304
      response.end()
      return
    }
    response.setHeader('Content-Length', body.length)
    response.statusCode = found.status
    response.end(request.method === 'HEAD' ? undefined : body)
  }
}

/** Serves `dist-styles/` (`root`) under `/styles/` on the dev server and in `vite preview`. */
export function localStyleSite(root: string): Plugin {
  return {
    name: 'gladoffice-local-style-site',
    configureServer(server) {
      server.middlewares.use(styleSiteMiddleware(root))
    },
    configurePreviewServer(server) {
      server.middlewares.use(styleSiteMiddleware(root))
    },
  }
}
