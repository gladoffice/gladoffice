// SPDX-License-Identifier: Apache-2.0
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { readFile } from 'node:fs/promises'
import { Server } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EventEmitter, once } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import {
  createServer,
  loadConfigFromFile,
  normalizePath,
  type InlineConfig,
  type ViteDevServer,
} from 'vite'
import { sitePages } from '../config/site-pages'
import { loadShellComponents } from '../config/topbar-renderer'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const temporary: string[] = []
let server: ViteDevServer | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

async function serve(root: string, config: InlineConfig = {}) {
  const lifecycle = new EventEmitter()
  const ready = once(lifecycle, 'ready')
  server = await createServer({
    ...config,
    configFile: false,
    root,
    // Watch only the fixture tree. Missing public and env paths can trigger ready early.
    publicDir: false,
    envDir: false,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    plugins: [
      ...(config.plugins ?? []),
      {
        name: 'test-dev-server-events',
        configureServer({ watcher }) {
          watcher.once('ready', () => lifecycle.emit('ready'))
        },
        hotUpdate({ type, file }) {
          // Vite invalidates the module graph before invoking the HMR hook.
          if (type === 'update' && this.environment.name === 'client') lifecycle.emit(file)
        },
      },
    ],
    server: { ...config.server, ws: false },
  })
  const http = server.httpServer!
  const listening = once(http, 'listening')
  http.listen(0, '127.0.0.1')
  await Promise.all([ready, listening])
  const address = http.address()
  if (!address || typeof address === 'string') throw new Error('Missing dev server address')
  return {
    url: `http://127.0.0.1:${address.port}`,
    watcher: server.watcher,
    async overwrite(file: string, text: string) {
      const updated = once(lifecycle, normalizePath(file))
      writeFileSync(file, text)
      await updated
    },
  }
}

async function fixture() {
  const base = mkdtempSync(resolve(tmpdir(), 'gladoffice-dev-'))
  temporary.push(base)
  const root = resolve(base, 'apps/web')
  mkdirSync(resolve(root, 'config'), { recursive: true })
  symlinkSync(resolve(repo, 'node_modules'), resolve(base, 'node_modules'), 'junction')
  symlinkSync(resolve(repo, 'packages'), resolve(base, 'packages'), 'junction')
  cpSync(resolve(repo, 'tools/svelte-warnings.mjs'), resolve(base, 'tools/svelte-warnings.mjs'))
  symlinkSync(resolve(repo, 'apps/web/src'), resolve(root, 'src'), 'junction')
  cpSync(resolve(repo, 'apps/web/site'), resolve(root, 'site'), { recursive: true })
  for (const file of [
    'site-pages.ts',
    'site-page-html.ts',
    'shell-dictionaries.ts',
    'topbar-renderer.ts',
  ])
    cpSync(resolve(repo, `apps/web/config/${file}`), resolve(root, `config/${file}`))
  const dev = await serve(root, {
    plugins: [sitePages({ version: 'test', siteUrl: 'https://gladoffice.com/' })],
    server: { fs: { allow: [base, repo] }, watch: { followSymlinks: false } },
  })
  return { root, ...dev }
}

it('site pages show current strings and renderer after source edits', async () => {
  const { root, url, overwrite } = await fixture()
  async function expectPage(page: string, ...markers: string[]) {
    const response = await fetch(`${url}/${page}`)
    expect(response.status, page).toBe(200)
    const html = await response.text()
    for (const marker of markers) expect(html, page).toContain(marker)
  }
  // All routes use the same SSR module. Prime it with a single request.
  await expectPage('about', 'Open GladOffice')

  const strings = resolve(root, 'site/en.ts')
  await overwrite(
    strings,
    (await readFile(strings, 'utf8')).replace('Open {brand}', 'Open latest app'),
  )
  await expectPage('about', 'Open latest app')

  const renderer = resolve(root, 'config/site-pages.ts')
  await overwrite(
    renderer,
    (await readFile(renderer, 'utf8')).replace('<main ', '<main data-current-renderer '),
  )
  for (const page of ['about', 'privacy', 'licenses', 'connector'])
    await expectPage(page, 'Open latest app', 'data-current-renderer')
})

it('the site page components compile without opening a listening socket', async () => {
  const listen = vi.spyOn(Server.prototype, 'listen')
  try {
    await loadShellComponents()
    expect(listen).not.toHaveBeenCalled()
  } finally {
    listen.mockRestore()
  }
})

it('bulk library changes leave the dev server responsive and source HMR active', async () => {
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development' },
    resolve(repo, 'apps/web/vite.config.ts'),
  )
  // the long form of the temp folder: on Windows TEMP may hold an 8.3 short name
  // (C:\Users\RUNNER~1), and Vite refuses to serve any path with a `~` there
  const base = mkdtempSync(resolve(realpathSync.native(tmpdir()), 'gladoffice-watch-'))
  temporary.push(base)
  const data = [
    'packages/templates/templates',
    'packages/templates/assets/img',
    'packages/templates/translations/fr',
    'packages/templates/generated/translations/fr',
    'packages/stylepick/dist/static',
    'packages/music-library/library',
    'dist-tmpl',
  ]
  for (const folder of [...data, 'packages/templates/src', 'apps/web/src']) {
    mkdirSync(resolve(base, folder), { recursive: true })
    writeFileSync(resolve(base, folder, 'sample.json'), '{}')
  }
  writeFileSync(resolve(base, 'index.html'), '<h1>Development app</h1>')
  const { url, watcher, overwrite } = await serve(base, {
    server: { watch: loaded!.config.server?.watch },
  })
  const watched = watcher.getWatched()
  for (const folder of data) expect(watched[resolve(base, folder)], folder).toBeUndefined()
  expect(watched[resolve(base, 'packages/templates/src')]).toContain('sample.json')
  expect(watched[resolve(base, 'apps/web/src')]).toContain('sample.json')
  await overwrite(resolve(base, 'apps/web/src/sample.json'), '{"updated":true}')
  const response = await fetch(url)
  expect(await response.text()).toContain('Development app')
})
