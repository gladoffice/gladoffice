#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Serves a static directory with the headers of its `_headers` file, the way the
 * host does. For local runs of the template site, the picture site and the font site
 * (docs/spec/architecture.md, Templates, Pictures site and Fonts site):
 *   node tools/serve-static.mjs dist-tmpl 4175
 *   node tools/serve-static.mjs dist-font 4176
 *   node tools/serve-static.mjs dist-img 4177
 * Redirects in its `_redirects` file (`/from/* /to/:splat 302`) are followed as the host
 * does, keeping the query, so the app's New links work (docs/spec/shell.md, Deep links):
 *   node tools/serve-static.mjs dist 4600
 * With `--pages` it serves a site of pages as Cloudflare Pages does: `/a` from `a.html`, `/a/`
 * from `a/index.html`, a missing page from the nearest `404.html` (the style site,
 * docs/spec/styles-site.md):
 *   node tools/serve-static.mjs dist-styles 4263 --pages
 */
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { headersForPath, staticHeadersFile } from '../apps/web/config/static-headers.ts'

const pages = process.argv.includes('--pages')
const [directory = 'dist-tmpl', port = '4175'] = process.argv
  .slice(2)
  .filter((a) => a !== '--pages')
const root = resolve(directory)
const rules = staticHeadersFile(resolve(root, '_headers'))
const types = {
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  // module workers and scripts are refused under any other type (the pdf.js worker,
  // onnxruntime); the host serves both as JavaScript and WebAssembly
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
}
const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/** the `_redirects` rules: [from, to, status], `*` in `from` and `:splat` in `to` */
const redirects = isFile(resolve(root, '_redirects'))
  ? readFileSync(resolve(root, '_redirects'), 'utf8')
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .filter(([from, to]) => from?.startsWith('/') && to)
  : []

/** where a request is redirected to, its query kept; null when no rule matches */
function redirected(url) {
  for (const [from, to, status = '302'] of redirects) {
    const star = from.endsWith('*')
    const head = star ? from.slice(0, -1) : from
    if (star ? !url.pathname.startsWith(head) : url.pathname !== from) continue
    const target = to.replace(':splat', star ? url.pathname.slice(head.length) : '')
    const [path, hash = ''] = target.split('#')
    return { location: `${path}${url.search}${hash ? `#${hash}` : ''}`, status: Number(status) }
  }
  return null
}

/** the file a page path is served from, as Cloudflare Pages finds it */
function pageFile(pathname) {
  const file = resolve(root, `.${pathname}`)
  if (isFile(file)) return { file, status: 200 }
  for (const candidate of [`${file}.html`, resolve(file, 'index.html')])
    if (isFile(candidate)) return { file: candidate, status: 200 }
  // the nearest 404.html up the path
  for (let dir = resolve(file, '..'); dir.startsWith(root); dir = resolve(dir, '..')) {
    if (isFile(resolve(dir, '404.html'))) return { file: resolve(dir, '404.html'), status: 404 }
    if (dir === root) break
  }
  return { file, status: 404 }
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost')
  const moved = redirected(url)
  if (moved) {
    response.writeHead(moved.status, { Location: moved.location }).end()
    return
  }
  const pathname = decodeURIComponent(url.pathname)
  const found = pages ? pageFile(pathname) : { file: resolve(root, `.${pathname}`), status: 200 }
  const file = found.file
  for (const [name, value] of Object.entries(headersForPath(rules(), pathname)))
    response.setHeader(name, value)
  // a missing file, or one a rebuild removed after the lookup, is a 404, never a crash
  let body
  try {
    body = file.startsWith(root + sep) && isFile(file) ? readFileSync(file) : undefined
  } catch {}
  if (!body) {
    response.writeHead(404).end()
    return
  }
  const etag = `"${createHash('sha1').update(body).digest('hex')}"`
  response.setHeader('ETag', etag)
  response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
  response.setHeader('Content-Length', body.length)
  if (request.headers['if-none-match'] === etag) response.writeHead(304).end()
  else response.writeHead(found.status).end(request.method === 'HEAD' ? undefined : body)
})
server.listen(Number(port), '127.0.0.1', () => {
  const address = /** @type {import('node:net').AddressInfo} */ (server.address())
  console.log(`${root} on http://127.0.0.1:${address.port}`)
})
