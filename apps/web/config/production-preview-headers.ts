// SPDX-License-Identifier: Apache-2.0
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { headersForPath, missingFile, staticHeadersFile } from './static-headers'
import { ttReportCollector } from './tt-report'
import { outDir } from './build-env'

export function productionPreviewHeaders(): Plugin {
  return {
    name: 'gladoffice-production-preview-headers',
    configurePreviewServer(server) {
      const path = resolve(outDir, '_headers')
      if (!existsSync(path))
        throw new Error('Build the static distribution before previewing its security headers.')
      const rules = staticHeadersFile(path)
      const served = resolve(server.config.root, server.config.build.outDir)
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        for (const [name, value] of Object.entries(headersForPath(rules(), pathname)))
          response.setHeader(name, value)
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
