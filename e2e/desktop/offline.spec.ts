// SPDX-License-Identifier: Apache-2.0
// Offline mode (docs/spec/desktop.md, Offline mode): after a download from a tiny stand-in for
// our sites, the app answers a font, a template picture and an SVG from disk with the network
// switched off. The stand-in is a local server the app downloads from (GLADOFFICE_OFFLINE_SOURCE)
// and the pinned list a fixture (GLADOFFICE_OFFLINE_LIST); the page is a bare one, so the test
// needs no web build.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { repoRoot as repo } from '../web/helpers'
import { launchApp, type Launched } from './electron'

const FONT = 'packages/fonts/hosted/literata/ceed7f68b3f86963.woff2'
const PICTURE = 'packages/templates/assets/img/img1-texture-paper-91b29b30c4.webp'
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>'
const FILES: Record<string, Buffer> = {}

let launched: Launched
let server: Server
let base: string

test.beforeAll(async () => {
  test.skip(
    !existsSync(join(repo, FONT)) || !existsSync(join(repo, PICTURE)),
    'no fetched packs: run bun run assets:fetch',
  )
  FILES['https://font0.gladoffice.com/literata/ceed7f68b3f86963.woff2'] = readFileSync(
    join(repo, FONT),
  )
  FILES['https://img0.gladoffice.com/paper.webp'] = readFileSync(join(repo, PICTURE))
  FILES['https://tmpl0.gladoffice.com/svg/library/square.svg'] = Buffer.from(SVG)
  base = mkdtempSync(join(tmpdir(), 'gladoffice-offline-e2e-'))
  mkdirSync(join(base, 'dist'))
  writeFileSync(join(base, 'dist', 'index.html'), '<!doctype html><title>offline</title>')
  const files = Object.fromEntries(
    Object.entries(FILES).map(([url, bytes]) => [
      url,
      [bytes.length, createHash('sha256').update(bytes).digest('hex')],
    ]),
  )
  writeFileSync(
    join(base, 'list.json'),
    JSON.stringify({ version: 1, pictures: ['https://img0.gladoffice.com'], files }),
  )
  // http://127.0.0.1:<port>/<host>/<path>, as GLADOFFICE_OFFLINE_SOURCE asks
  server = createServer((request, response) => {
    const body = FILES[`https:/${request.url}`]
    response.writeHead(body ? 200 : 404).end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  launched = await launchApp([], [], undefined, {
    GLADOFFICE_DIST: join(base, 'dist'),
    GLADOFFICE_OFFLINE_LIST: join(base, 'list.json'),
    GLADOFFICE_OFFLINE_SOURCE: `http://127.0.0.1:${port}/`,
  })
})

test.afterAll(async () => {
  await launched?.close()
  server?.close()
  if (base) rmSync(base, { recursive: true, force: true })
})

test('started with the network switched off, the app asks no site for anything, a spelling dictionary included', async () => {
  const userData = join(base, 'switched-off')
  mkdirSync(join(userData, 'offline'), { recursive: true })
  writeFileSync(join(userData, 'offline', 'settings.json'), '{"noNetwork":true}')
  // the net log, as the dictionary's download passes no webRequest guard that could tell of it
  const log = join(base, 'net.json')
  const off = await launchApp([`--log-net-log=${log}`], [], userData, {
    GLADOFFICE_DIST: join(base, 'dist'),
    GLADOFFICE_OFFLINE_LIST: join(base, 'list.json'),
  })
  try {
    // Linux downloads a dictionary; the other systems have their own checker
    if (process.platform === 'linux')
      await expect.poll(() => readFileSync(log, 'utf8')).toMatch(/"url":"[^"]*\/dict\/[^"]*\.bdic"/)
  } finally {
    await off.close()
  }
  expect(readFileSync(log, 'utf8').match(/"url":"(https?|wss?):[^"]*/g) ?? []).toEqual([])
})

type Desktop = { invoke(command: string, args?: unknown): Promise<unknown> }

test('after a download a font, a template picture and an SVG load with the network switched off', async () => {
  const { page } = launched
  const invoke = (command: string, args?: unknown) =>
    page.evaluate(
      ([name, values]) =>
        (window as unknown as { gladofficeDesktop: Desktop }).gladofficeDesktop.invoke(
          name!,
          values,
        ),
      [command, args] as const,
    )
  expect(await invoke('offline_download', { tier: 'everything' })).toEqual({
    done: 3,
    failed: 0,
    paused: false,
  })
  await invoke('offline_set_no_network', { on: true })
  await new Promise<void>((done) => server.close(() => done()))
  const loaded = await page.evaluate(async () => {
    const svg = await (await fetch('https://tmpl0.gladoffice.com/svg/library/square.svg')).text()
    const picture = await new Promise<number>((done) => {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.onload = () => done(image.naturalWidth)
      image.onerror = () => done(0)
      image.src = 'https://img0.gladoffice.com/paper.webp'
    })
    const face = new FontFace(
      'Offline Literata',
      'url(https://font0.gladoffice.com/literata/ceed7f68b3f86963.woff2)',
    )
    await face.load().catch(() => undefined)
    const other = await fetch('https://font0.gladoffice.com/literata/font.css').then(
      (response) => response.status,
      () => 'refused',
    )
    return { svg: svg.startsWith('<svg'), picture: picture > 0, font: face.status, other }
  })
  expect(loaded).toEqual({ svg: true, picture: true, font: 'loaded', other: 'refused' })
  const status = (await invoke('offline_status')) as { noNetwork: boolean }
  expect(status.noNetwork).toBe(true)
})
