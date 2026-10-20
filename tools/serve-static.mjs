#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Serves a static directory with the headers of its `_headers` file, the way the
 * host does. For local runs of the template site, the picture site and the font site
 * (docs/spec/architecture.md, Templates, Pictures site and Fonts site):
 *   node tools/serve-static.mjs dist-tmpl 4175
 *   node tools/serve-static.mjs dist-font 4176
 *   node tools/serve-static.mjs dist-img 4177
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { headersForPath, parseStaticHeaders } from '../apps/web/config/static-headers.ts'

const [directory = 'dist-tmpl', port = '4175'] = process.argv.slice(2)
const root = resolve(directory)
const rules = parseStaticHeaders(readFileSync(resolve(root, '_headers'), 'utf8'))
const types = {
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

createServer((request, response) => {
  const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  const file = resolve(root, `.${pathname}`)
  for (const [name, value] of Object.entries(headersForPath(rules, pathname)))
    response.setHeader(name, value)
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end()
    return
  }
  const body = readFileSync(file)
  const etag = `"${createHash('sha1').update(body).digest('hex')}"`
  response.setHeader('ETag', etag)
  response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream')
  response.setHeader('Content-Length', body.length)
  if (request.headers['if-none-match'] === etag) response.writeHead(304).end()
  else response.writeHead(200).end(request.method === 'HEAD' ? undefined : body)
}).listen(Number(port), '127.0.0.1', () => console.log(`${root} on http://127.0.0.1:${port}`))
