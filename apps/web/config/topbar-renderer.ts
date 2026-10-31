// SPDX-License-Identifier: Apache-2.0
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import type { Component } from 'svelte'
import type { TopBarProps } from '../src/topbar'
import type { AboutSite } from '../src/components/AboutDialog.svelte'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export interface ShellComponents {
  TopBar: Component<TopBarProps>
  AboutDialog: Component<{ site: AboutSite }>
}

/**
 * Compile the real shell components for the server only; no runtime goes into site
 * pages (docs/spec/site-pages.md): the top bar and the About dialog.
 */
export async function loadShellComponents(): Promise<ShellComponents> {
  const server = await createServer({
    configFile: false,
    root,
    plugins: [svelte({ configFile: false, compilerOptions: { dev: false } })],
    server: { middlewareMode: true, watch: null },
    appType: 'custom',
    ssr: { noExternal: [/^@gladoffice\//] },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    return {
      TopBar: (await server.ssrLoadModule('/src/components/TopBar.svelte')).default,
      AboutDialog: (await server.ssrLoadModule('/src/components/AboutDialog.svelte')).default,
    }
  } finally {
    await server.close()
  }
}
