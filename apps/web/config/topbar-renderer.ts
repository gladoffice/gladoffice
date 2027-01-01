// SPDX-License-Identifier: Apache-2.0
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { warningFilter } from '../../../tools/svelte-warnings.mjs'
import type { Component } from 'svelte'
import type { TopBarProps } from '../src/topbar'
import type { SiteFooterProps } from '../src/site-footer'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export interface ShellComponents {
  TopBar: Component<TopBarProps>
  SiteFooter: Component<SiteFooterProps>
}

/**
 * Compile the real shell components for the server only; no runtime goes into site
 * pages (docs/spec/site-pages.md): the top bar and the site footer.
 */
export async function loadShellComponents(): Promise<ShellComponents> {
  const server = await createServer({
    configFile: false,
    root,
    // any other Vite server on this root (the dev server's open pages) would 504 if this one
    // re-optimised their shared deps cache
    cacheDir: resolve(root, 'node_modules/.vite-shell-components'),
    plugins: [svelte({ configFile: false, compilerOptions: { dev: false, warningFilter } })],
    server: { middlewareMode: true, watch: null, ws: false },
    appType: 'custom',
    ssr: { noExternal: [/^@gladoffice\//] },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    return {
      TopBar: (await server.ssrLoadModule('/src/components/TopBar.svelte')).default,
      SiteFooter: (await server.ssrLoadModule('/src/components/SiteFooter.svelte')).default,
    }
  } finally {
    await server.close()
  }
}
