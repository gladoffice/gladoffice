// SPDX-License-Identifier: Apache-2.0
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import type { Component } from 'svelte'
import type { TopBarProps } from '../src/topbar'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Compile the real shell component for the server only; no runtime goes into site pages. */
export async function loadTopBar(): Promise<Component<TopBarProps>> {
  const server = await createServer({
    configFile: false,
    root,
    plugins: [svelte({ configFile: false, compilerOptions: { dev: false } })],
    server: { middlewareMode: true, watch: null },
    appType: 'custom',
    ssr: { noExternal: ['@gladoffice/i18n'] },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    return (await server.ssrLoadModule('/src/components/TopBar.svelte')).default
  } finally {
    await server.close()
  }
}
