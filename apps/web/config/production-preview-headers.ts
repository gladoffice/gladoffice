// SPDX-License-Identifier: Apache-2.0
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { headersForPath, missingFile, staticHeadersFile } from './static-headers'
import { ttReportCollector } from './tt-report'
import { outDir } from './build-env'
import { localContentOrigins } from './usercontent-site'

export function productionPreviewHeaders(): Plugin {
  return {
    name: 'gladoffice-production-preview-headers',
    configurePreviewServer(server) {
      const path = resolve(outDir, '_headers')
      if (!existsSync(path))
        throw new Error('Build the static distribution before previewing its security headers.')
      const rules = staticHeadersFile(path)
      const port = server.config.preview.port ?? 4173
      const scheme = server.config.preview.https ? 'https:' : 'http:'
      const served = resolve(server.config.root, server.config.build.outDir)
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        const contentFrames = localContentOrigins(scheme, port, request.headers.host).join(' ')
        for (const [name, value] of Object.entries(headersForPath(rules(), pathname)))
          response.setHeader(
            name,
            // the app frames the local content server, as it frames the content site
            name === 'Content-Security-Policy'
              ? value.replace(/frame-src ([^;]*)/, `frame-src $1 ${contentFrames}`)
              : value,
          )
        if (missingFile(served, pathname)) {
          response.statusCode = 404
          response.end()
          return
        }
        next()
      })
      // Trusted Types collection (docs/spec/architecture.md, Trusted Types, step 2)
      const ttReport = process.env.GLADOFFICE_TT_REPORT
      if (ttReport) server.middlewares.use(ttReportCollector(ttReport))
    },
  }
}
