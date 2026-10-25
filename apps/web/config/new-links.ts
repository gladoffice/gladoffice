// SPDX-License-Identifier: Apache-2.0
/**
 * New links (docs/spec/shell.md, New links): `/new/<type>` is the app's hash route
 * `/#/new/<type>`. The shipped `_redirects` does this on Cloudflare Pages; this plugin
 * does it for `vite dev` and `vite preview`.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

/** Where a path goes: `/new/<type>` to `/#/new/<type>`, `/new` to `/`; otherwise undefined. */
export function newLinkLocation(pathname: string): string | undefined {
  const match = /^\/new(?:\/(.*))?$/i.exec(pathname)
  if (!match) return undefined
  return match[1] ? `/#/new/${match[1]}` : '/'
}

export function newLinks(): Plugin {
  const redirect = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
    const location = newLinkLocation(new URL(request.url ?? '/', 'http://localhost').pathname)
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
