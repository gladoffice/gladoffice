// SPDX-License-Identifier: Apache-2.0
/**
 * The content origin on this machine and in the build (docs/spec/architecture.md, Outside
 * content): the build writes `dist-usercontent/`; the dev server and `vite preview` start
 * a second server on their own port + 10 that serves it (the dev server from the sources),
 * framed by that app only.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { createServer as createSecureServer, type ServerOptions } from 'node:https'
import { existsSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import type { Plugin } from 'vite'
import { headersForPath, staticHeadersFile } from './static-headers'
import { LOCAL_PORT_OFFSET, contentSite, writeContentSite, type ContentPage } from './usercontent'

/**
 * The app's origins a local content server lets frame its pages: this machine's, and the
 * address a request reached it by (`host`, its Host header) when that is an IP address, as
 * for a preview on the LAN (the app derives its content origin the same way:
 * @gladoffice/ui/content-frame). `scheme`: 'http:' or 'https:'.
 */
export function localAppOrigins(scheme: string, port: number, host?: string): string[] {
  const origins = [`${scheme}//localhost:${port}`, `${scheme}//127.0.0.1:${port}`]
  const address = /^((?:\d+\.){3}\d+|\[[\da-f:.]+\])(?::\d+)?$/i.exec(host ?? '')?.[1]
  const own = address && `${scheme}//${address}:${port}`
  return own && !origins.includes(own) ? [...origins, own] : origins
}
/** the local content origins an app on `port` frames */
export const localContentOrigins = (scheme: string, port: number, host?: string) =>
  localAppOrigins(scheme, port + LOCAL_PORT_OFFSET, host)

/** the page names a dev server serves (plain) */
export function devContentPages(): Record<ContentPage, string> {
  return contentSite([], false).pages
}

/** the content server beside an app server: on its host, over HTTPS when the app is */
function listen(
  options: { host?: string | boolean; https?: ServerOptions },
  port: number,
  answer: (
    path: string,
    request: IncomingMessage,
  ) => { status: number; headers: Record<string, string>; body?: string },
): Server {
  const handle = (request: IncomingMessage, response: ServerResponse) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    const { status, headers, body } = answer(path, request)
    response.writeHead(status, headers)
    response.end(body)
  }
  const server = options.https ? createSecureServer(options.https, handle) : createServer(handle)
  const { host } = options
  server.listen(port, host === true ? '0.0.0.0' : typeof host === 'string' ? host : '127.0.0.1')
  return server
}

/**
 * Writes the content site after a build; serves it beside the dev server and the preview.
 * `siteUrl`: the production site, whose origin the built pages accept and allow to frame them.
 */
export function usercontentSite(outDir: string, siteUrl: string): Plugin {
  let servers: Server[] = []
  const close = () => {
    for (const server of servers) server.close()
    servers = []
  }
  return {
    name: 'gladoffice-usercontent-site',
    closeBundle() {
      writeContentSite(outDir, siteUrl)
    },
    configureServer(server) {
      const port = server.config.server.port ?? 4173
      const scheme = server.config.server.https ? 'https:' : 'http:'
      const site = contentSite([], false)
      servers.push(
        listen(server.config.server, port + LOCAL_PORT_OFFSET, (path, request) => {
          const file = path.slice(1)
          return site.files[file] !== undefined
            ? {
                status: 200,
                headers: site.headers(file, localAppOrigins(scheme, port, request.headers.host)),
                body: site.files[file],
              }
            : { status: 404, headers: {} }
        }),
      )
      server.httpServer?.on('close', close)
    },
    configurePreviewServer(server) {
      const port = server.config.preview.port ?? 4173
      const headersFile = resolve(outDir, '_headers')
      if (!existsSync(headersFile))
        throw new Error('Build the content site (dist-usercontent/) before previewing it.')
      const rules = staticHeadersFile(headersFile)
      const scheme = server.config.preview.https ? 'https:' : 'http:'
      servers.push(
        listen(server.config.preview, port + LOCAL_PORT_OFFSET, (path, request) => {
          const file = resolve(outDir, `.${path}`)
          if (
            // the system's separator: a `/` test refused every page on Windows
            !file.startsWith(resolve(outDir) + sep) ||
            path.endsWith('_headers') ||
            !existsSync(file) ||
            !path.endsWith('.html')
          )
            return { status: 404, headers: {} }
          const headers = headersForPath(rules(), path)
          // framed by this preview's app, not the production one
          const csp = headers['Content-Security-Policy']
          const ancestors = localAppOrigins(scheme, port, request.headers.host).join(' ')
          if (csp)
            headers['Content-Security-Policy'] = csp.replace(
              /frame-ancestors [^;]*/,
              `frame-ancestors ${ancestors}`,
            )
          return { status: 200, headers, body: readFileSync(file, 'utf8') }
        }),
      )
      server.httpServer?.on('close', close)
    },
  }
}
