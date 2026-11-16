// SPDX-License-Identifier: Apache-2.0
/**
 * New links (docs/spec/shell.md, New links): `/new/<type>` is the app's hash route
 * `/#/new/<type>`, and `/convert` and `/viewers` are `/#/convert` and `/#/viewers`. The shipped `_redirects` does this on
 * Cloudflare Pages; this plugin does it for `vite dev` and `vite preview`.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/**
 * Where a path goes: `/new/<type>` to `/#/new/<type>`, `/new` to `/`, the exact paths
 * `/convert` and `/viewers` to their hash routes (shell.md, Batch convert page; never
 * `/convert/*`, the converter's files); otherwise undefined. The query goes with it (`/new?template=<id>` to
 * `/?template=<id>`; shell.md, Deep links).
 */
export function newLinkLocation(pathname: string, search = ''): string | undefined {
  if (pathname === '/convert' || pathname === '/viewers') return `/${search}#${pathname}`
  const match = /^\/new(?:\/(.*))?$/i.exec(pathname)
  if (!match) return undefined
  return match[1] ? `/${search}#/new/${match[1]}` : `/${search}`
}

export function newLinks(): Plugin {
  const redirect = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const location = newLinkLocation(url.pathname, url.search)
    if (!location) return next()
    response.statusCode = 302
    response.setHeader('Location', location)
    response.end()
  }
  return {
    name: 'gladoffice-new-links',
    configureServer: (server) => void server.middlewares.use(redirect),
    configurePreviewServer: (server) => void server.middlewares.use(redirect),
  }
}
