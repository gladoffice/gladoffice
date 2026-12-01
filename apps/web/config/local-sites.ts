// SPDX-License-Identifier: Apache-2.0
/**
 * The style site, the Help site and the developer docs on the app's own local servers
 * (docs/spec/styles-site.md, Local review; architecture.md, Build and hosting): the dev server
 * and `vite preview` answer each path that a deploy routes to the style, Help or docs Worker
 * (`site-workers.ts`, from the wrangler files) from `dist-styles/`, `dist-help/` or
 * `dist-docs/`, with that folder's header rules and the host's page lookup, so one port shows
 * all four sites as after a deploy. Nothing is copied; without a site's build its paths stay
 * the app's.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import type { Connect, Plugin } from 'vite'
import { readSiteWorkers, workerFor } from './site-workers'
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

const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/**
 * The file a path of a site's folder `root` is served from, as the host finds it: the file
 * itself, `<path>.html`, `<path>/index.html`, else the nearest `404.html` up the path.
 */
export function sitePageFile(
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

/**
 * The folder that answers `pathname` locally: the style, Help or docs site's when a deploy
 * routes the path to its Worker and its build is there, else undefined (the app's).
 */
export function localSiteFolder(
  repoRoot: string,
  pathname: string,
  workers = readSiteWorkers(repoRoot),
): string | undefined {
  const worker = workerFor(pathname, workers)
  if (!worker || worker.site === 'app') return undefined
  const root = resolve(repoRoot, worker.directory)
  return existsSync(resolve(root, '_headers')) ? root : undefined
}

function sitesMiddleware(repoRoot: string): Connect.NextHandleFunction {
  const workers = readSiteWorkers(repoRoot)
  const rules = new Map<string, ReturnType<typeof staticHeadersFile>>()
  return (request: IncomingMessage, response: ServerResponse, next: Connect.NextFunction) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
    const root = localSiteFolder(repoRoot, pathname, workers)
    if (!root) return next()
    if (!rules.has(root)) rules.set(root, staticHeadersFile(resolve(root, '_headers')))
    const found = sitePageFile(root, pathname)
    for (const [name, value] of Object.entries(headersForPath(rules.get(root)!(), pathname)))
      response.setHeader(name, value)
    // a file a rebuild removed after the lookup is a 404 too, never a crash
    let body: Buffer | undefined
    try {
      body = found && readFileSync(found.file)
    } catch {}
    if (!found || !body) {
      response.statusCode = 404
      response.end()
      return
    }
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

/** Serves `dist-styles/`, `dist-help/` and `dist-docs/` (beside `repoRoot`'s dist/) on their paths. */
export function localSites(repoRoot: string): Plugin {
  return {
    name: 'gladoffice-local-sites',
    configureServer(server) {
      server.middlewares.use(sitesMiddleware(repoRoot))
    },
    configurePreviewServer(server) {
      server.middlewares.use(sitesMiddleware(repoRoot))
    },
  }
}
