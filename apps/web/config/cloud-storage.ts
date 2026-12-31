// SPDX-License-Identifier: Apache-2.0
// Google Drive in this build, from its environment variables, and the two pages it needs: the
// helper site (dist-drive/) and the page Google's answer comes back to (docs/spec/cloud-storage.md).
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import type { Plugin } from 'vite'
import type { CloudStorageBuild } from '@gladoffice/platform/cloud-build'
import type { HelperConfig } from '../src/cloud/pages/helper'
import { NO_ERROR_REPORTS } from './static-headers'

const PAGES = resolve(dirname(fileURLToPath(import.meta.url)), '../src/cloud/pages')
const RETURN_PAGE = 'cloud-return.html'

export interface CloudStorageSetup {
  /** what the app knows (`CLOUD_STORAGE`) */
  app: CloudStorageBuild
  helper: HelperConfig
}

/** null without a client id and a Picker key, and in the desktop and mobile apps' build */
export function cloudStorageSetup(
  env: Record<string, string | undefined>,
  siteUrl: string,
): CloudStorageSetup | null {
  const { GLADOFFICE_GOOGLE_CLIENT_ID: client, GLADOFFICE_GOOGLE_PICKER_KEY: key } = env
  if (!client || !key || env.GLADOFFICE_MODELS_URL) return null
  const site = new URL(siteUrl)
  const own = `${site.protocol}//drive.${site.host}/`
  const helper = new URL(env.GLADOFFICE_DRIVE_HELPER_URL || own).href
  return {
    app: {
      app: site.origin,
      helper,
      api: env.GLADOFFICE_GOOGLE_API_URL || 'https://www.googleapis.com',
    },
    helper: {
      client,
      key,
      // Drive ties a picked file to the project of this number, which begins the client id
      project: client.split('-')[0]!,
      own: helper,
      back: new URL(RETURN_PAGE, site).href,
      signIn: env.GLADOFFICE_GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
      picker: env.GLADOFFICE_GOOGLE_PICKER_URL || 'https://apis.google.com/js/api.js',
    },
  }
}

/** the worker's own policy: with the site's, it lets that file alone connect to Drive */
export const workerHeaders = ({ app }: CloudStorageSetup): string => `
# The one file that connects to Google Drive (docs/spec/cloud-storage.md, 3)
/assets/drive.worker-*
  Content-Security-Policy: connect-src ${new URL(app.api).origin}
`

export function helperHeaders({ helper }: CloudStorageSetup): string {
  const policy = [
    "default-src 'none'",
    `script-src 'self' ${new URL(helper.picker).origin}`,
    // the Picker is a frame of Google Docs, which shows the sign-in when it has to
    'frame-src https://docs.google.com https://drive.google.com https://accounts.google.com',
    "style-src 'self' 'unsafe-inline'",
    'img-src https://*.gstatic.com https://*.googleusercontent.com',
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ]
  return `# SPDX-License-Identifier: Apache-2.0
# The Google Drive helper site (docs/spec/cloud-storage.md, 3), written by
# apps/web/config/cloud-storage.ts. No Cross-Origin-Embedder-Policy: the Picker's frame has none.
/*
  Content-Security-Policy: ${policy.join('; ')}
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Cache-Control: no-cache
${NO_ERROR_REPORTS}`
}

const page = (script: string) => `<!doctype html>
<!-- SPDX-License-Identifier: Apache-2.0 -->
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <meta name="robots" content="noindex" />
    <meta name="color-scheme" content="light dark" />
    <title>GladOffice – Google Drive</title>
    <script src="${script}" defer></script>
  </head>
  <body></body>
</html>
`

const bundle = (name: string, define: Record<string, string> = {}) =>
  buildSync({
    entryPoints: [resolve(PAGES, `${name}.main.ts`)],
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    minify: true,
    banner: { js: '// SPDX-License-Identifier: Apache-2.0' },
    define,
  }).outputFiles[0]!.text

export function writeCloudStorage(
  dist: string,
  helperDir: string,
  setup: CloudStorageSetup | null,
): void {
  rmSync(helperDir, { recursive: true, force: true })
  if (!setup) return
  mkdirSync(helperDir, { recursive: true })
  writeFileSync(resolve(helperDir, 'index.html'), page('/drive.js'))
  writeFileSync(
    resolve(helperDir, 'drive.js'),
    bundle('helper', { __HELPER__: JSON.stringify(setup.helper) }),
  )
  writeFileSync(resolve(helperDir, '_headers'), helperHeaders(setup))
  writeFileSync(resolve(dist, RETURN_PAGE), page('cloud-return.js'))
  writeFileSync(resolve(dist, 'cloud-return.js'), bundle('return'))
  appendFileSync(resolve(dist, '_headers'), workerHeaders(setup))
}

export const cloudStorage = (...where: Parameters<typeof writeCloudStorage>): Plugin => ({
  name: 'gladoffice-cloud-storage',
  apply: 'build',
  enforce: 'pre',
  // Vite writes a worker as soon as a module naming it is read, before dead code goes
  load: (id) =>
    !where[2] && /\/src\/cloud\/(?:host|shell)\.ts$/.test(id) ? 'export {}' : undefined,
  closeBundle() {
    writeCloudStorage(...where)
  },
})
