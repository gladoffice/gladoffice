// SPDX-License-Identifier: Apache-2.0
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { afterEach, expect, it } from 'vitest'
import { createServer, loadConfigFromFile, type ViteDevServer } from 'vite'
import { sitePages } from '../config/site-pages'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const temporary: string[] = []
let server: ViteDevServer | undefined

afterEach(async () => {
  await server?.close()
  server = undefined
  for (const path of temporary.splice(0)) rmSync(path, { recursive: true, force: true })
})

async function fixture() {
  const base = mkdtempSync(resolve(tmpdir(), 'gladoffice-dev-'))
  temporary.push(base)
  const root = resolve(base, 'apps/web')
  mkdirSync(resolve(root, 'config'), { recursive: true })
  symlinkSync(resolve(repo, 'node_modules'), resolve(base, 'node_modules'), 'junction')
  symlinkSync(resolve(repo, 'packages'), resolve(base, 'packages'), 'junction')
  symlinkSync(resolve(repo, 'apps/web/src'), resolve(root, 'src'), 'junction')
  cpSync(resolve(repo, 'apps/web/site'), resolve(root, 'site'), { recursive: true })
  for (const file of ['site-pages.ts', 'site-page-html.ts', 'topbar-renderer.ts'])
    cpSync(resolve(repo, `apps/web/config/${file}`), resolve(root, `config/${file}`))
  server = await createServer({
    configFile: false,
    root,
    logLevel: 'silent',
    plugins: [sitePages({ version: 'test', siteUrl: 'https://gladoffice.com/' })],
    server: { port: 0, host: '127.0.0.1', fs: { allow: [base, repo] } },
  })
  await server.listen()
  const address = server.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('Missing dev server address')
  return { root, url: `http://127.0.0.1:${address.port}` }
}

it('site pages show current strings and renderer after source edits', async () => {
  const { root, url } = await fixture()
  const pages = ['about', 'privacy', 'licenses', 'connector']
  for (const page of pages) expect((await fetch(`${url}/${page}`)).status).toBe(200)

  const strings = resolve(root, 'site/en.ts')
  server!.watcher.add(strings)
  await expect.poll(() => Object.values(server!.watcher.getWatched()).flat()).toContain('en.ts')
  const changed = once(server!.watcher, 'change')
  writeFileSync(
    strings,
    (await readFile(strings, 'utf8')).replace('Open {brand}', 'Open latest app'),
  )
  await changed
  for (const page of pages)
    await expect
      .poll(async () => (await fetch(`${url}/${page}`)).text())
      .toContain('Open latest app')

  const renderer = resolve(root, 'config/site-pages.ts')
  const rendererChanged = once(server!.watcher, 'change')
  writeFileSync(
    renderer,
    (await readFile(renderer, 'utf8')).replace('<main>', '<main data-current-renderer>'),
  )
  await rendererChanged
  for (const page of pages)
    await expect
      .poll(async () => (await fetch(`${url}/${page}`)).text())
      .toContain('data-current-renderer')
})

it('bulk library changes leave the dev server responsive and source HMR active', async () => {
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development' },
    resolve(repo, 'apps/web/vite.config.ts'),
  )
  const base = mkdtempSync(resolve(tmpdir(), 'gladoffice-watch-'))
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
  server = await createServer({
    configFile: false,
    root: base,
    logLevel: 'silent',
    server: { watch: loaded!.config.server?.watch, port: 0, host: '127.0.0.1' },
  })
  await server.listen()
  await expect
    .poll(() => server!.watcher.getWatched()[resolve(base, 'apps/web/src')])
    .toContain('sample.json')
  const watched = server.watcher.getWatched()
  for (const folder of data) expect(watched[resolve(base, folder)], folder).toBeUndefined()
  expect(watched[resolve(base, 'packages/templates/src')]).toContain('sample.json')
  const changed = once(server.watcher, 'change')
  writeFileSync(resolve(base, 'apps/web/src/sample.json'), '{"updated":true}')
  expect((await changed)[0]).toBe(resolve(base, 'apps/web/src/sample.json'))
  const address = server.httpServer!.address()
  if (!address || typeof address === 'string') throw new Error('Missing dev server address')
  const response = await fetch(`http://127.0.0.1:${address.port}`)
  expect(await response.text()).toContain('Development app')
})
