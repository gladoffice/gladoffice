// SPDX-License-Identifier: Apache-2.0
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { headersForPath, parseStaticHeaders } from '../../../../apps/web/config/static-headers'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const headers = headersForPath(
  parseStaticHeaders(readFileSync(resolve(root, 'apps/web/public/_headers'), 'utf8')),
  '/',
)
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  resolve: { alias: { '@gladoffice/platform': resolve(root, 'packages/platform/src/index.ts') } },
  server: {
    host: '127.0.0.1',
    port: 4197,
    strictPort: true,
    hmr: false,
    headers,
    fs: { allow: [resolve(root, '..'), realpathSync(resolve(root, 'node_modules'))] },
  },
})
