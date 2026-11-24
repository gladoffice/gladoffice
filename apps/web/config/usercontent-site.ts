// SPDX-License-Identifier: Apache-2.0
/**
 * The content origin on this machine and in the build (docs/spec/architecture.md, Outside
 * content): the build writes `dist-usercontent/`; the dev server and `vite preview` start
 * a second server on their own port + 10 that serves it (the dev server from the sources),
 * framed by that app only.
 */
import { createServer, type Server } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { headersForPath, staticHeadersFile } from './static-headers'
import { LOCAL_PORT_OFFSET, contentSite, writeContentSite, type ContentPage } from './usercontent'

/** the app's origins a local content server lets frame its pages */
export const localAppOrigins = (port: number) => [
  `http://localhost:${port}`,
  `http://127.0.0.1:${port}`,
]
/** the local content origins an app on `port` frames */
export const localContentOrigins = (port: number) => localAppOrigins(port + LOCAL_PORT_OFFSET)

/** the page names a dev server serves (plain) */
export function devContentPages(): Record<ContentPage, string> {
  return contentSite([], false).pages
}

function listen(
  host: string | boolean | undefined,
  port: number,
  answer: (path: string) => { status: number; headers: Record<string, string>; body?: string },
): Server {
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname
    const { status, headers, body } = answer(path)
    response.writeHead(status, headers)
    response.end(body)
  })
  server.listen(port, typeof host === 'string' ? host : '127.0.0.1')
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
      const site = contentSite([], false)
      servers.push(
        listen(server.config.server.host, port + LOCAL_PORT_OFFSET, (path) => {
          const file = path.slice(1)
          return site.files[file] !== undefined
            ? {
                status: 200,
                headers: site.headers(file, localAppOrigins(port)),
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
      const ancestors = `frame-ancestors ${localAppOrigins(port).join(' ')}`
      servers.push(
        listen(server.config.preview.host, port + LOCAL_PORT_OFFSET, (path) => {
          const file = resolve(outDir, `.${path}`)
          if (
            !file.startsWith(outDir + '/') ||
            path.endsWith('_headers') ||
            !existsSync(file) ||
            !path.endsWith('.html')
          )
            return { status: 404, headers: {} }
          const headers = headersForPath(rules(), path)
          // framed by this preview's app, not the production one
          const csp = headers['Content-Security-Policy']
          if (csp)
            headers['Content-Security-Policy'] = csp.replace(/frame-ancestors [^;]*/, ancestors)
          return { status: 200, headers, body: readFileSync(file, 'utf8') }
        }),
      )
      server.httpServer?.on('close', close)
    },
  }
}
