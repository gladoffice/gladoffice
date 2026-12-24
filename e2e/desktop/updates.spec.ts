// SPDX-License-Identifier: Apache-2.0
// Updates on the desktop (docs/spec/desktop-electron.md, Updates): a local feed in
// electron-updater's form, a package signed with a key of the test's own (a development run
// takes its public half from GLADOFFICE_UPDATE_PUBLIC_KEY), and an "AppImage" that is a
// script, so the test sees the new version start.
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { launchApp } from './electron'
import { answerClose, editText, homeReady, stubDialogs } from './desktop-helpers'

const NAME = 'GladOffice-linux-x86_64.AppImage'
// the new version, run by electron-updater after the install: it leaves a mark beside itself
const NEW_PACKAGE = Buffer.from('#!/bin/sh\ntouch "$0.ran"\n')

test.skip(process.platform !== 'linux', 'the AppImage is Linux only')

async function serve(folder: string): Promise<{ server: Server; url: string; asked: string[] }> {
  const asked: string[] = []
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://x').pathname
    asked.push(path)
    readFile(join(folder, decodeURIComponent(path.slice(1)))).then(
      (bytes) => response.end(bytes),
      () => response.writeHead(404).end(),
    )
  })
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))
  const { port } = server.address() as AddressInfo
  return { server, url: `http://127.0.0.1:${port}/`, asked }
}

function feed(bytes: Buffer): string {
  const sha512 = createHash('sha512').update(bytes).digest('base64')
  return [
    'version: 99.0.0',
    'files:',
    `  - url: ${NAME}`,
    `    sha512: ${sha512}`,
    `    size: ${bytes.length}`,
    `path: ${NAME}`,
    `sha512: ${sha512}`,
    "releaseDate: '2026-12-11T00:00:00.000Z'",
    '',
  ].join('\n')
}

const invoke = (page: Page, command: string, args?: unknown) =>
  page.evaluate(
    ([name, values]) =>
      (
        window as unknown as {
          gladofficeDesktop: { invoke(command: string, args?: unknown): Promise<unknown> }
        }
      ).gladofficeDesktop.invoke(name, values),
    [command, args] as const,
  )

async function setUp() {
  // an ES module, which Playwright's CommonJS transform of a spec cannot import statically
  const { minisign, publicKeyOf } = await import('../../apps/desktop/scripts/release-assets.mjs')
  const work = await mkdtemp(join(tmpdir(), 'gladoffice-updates-'))
  const site = join(work, 'feed')
  await mkdir(site)
  await writeFile(join(site, NAME), NEW_PACKAGE)
  await writeFile(join(site, 'latest-linux.yml'), feed(NEW_PACKAGE))
  const installed = join(work, 'installed', NAME)
  await mkdir(join(work, 'installed'))
  await writeFile(installed, 'the running version')
  const key = { keyId: randomBytes(8), privateKey: generateKeyPairSync('ed25519').privateKey }
  const local = await serve(site)
  const env = {
    GLADOFFICE_USER_DATA: join(work, 'user-data'),
    GLADOFFICE_UPDATE_URL: local.url,
    GLADOFFICE_UPDATE_PUBLIC_KEY: publicKeyOf(key),
    APPIMAGE: installed,
    XDG_CACHE_HOME: join(work, 'cache'),
  }
  const sign = (bytes: Buffer) =>
    writeFile(join(site, `${NAME}.minisig`), minisign(bytes, NAME, '99.0.0', key))
  return { work, local, env, installed, sign }
}

test('no update request is made before the first-run question is answered', async () => {
  const { work, local, env } = await setUp()
  const launched = await launchApp([], [], undefined, env)
  try {
    await expect(launched.page.locator('.create-card.image')).toBeVisible()
    // the app's own check would run ten seconds after start
    await launched.page.waitForTimeout(12_000)
    expect(local.asked).toEqual([])
    expect(await invoke(launched.page, 'updates_get')).toMatchObject({ answered: false })
  } finally {
    await launched.close()
    local.server.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('the updater installs a signed AppImage from a local latest.json and refuses a bad signature', async () => {
  const { work, local, env, installed, sign } = await setUp()
  const launched = await launchApp([], [], undefined, env)
  const state = async () =>
    ((await invoke(launched.page, 'updates_get')) as { status: { state: string } }).status.state
  try {
    await invoke(launched.page, 'updates_set_mode', { mode: 'notify' })
    const offered = { state: 'available', version: '99.0.0', action: 'offer' }

    await sign(Buffer.from('another file'))
    expect(await invoke(launched.page, 'updates_check')).toEqual(offered)
    expect(await invoke(launched.page, 'updates_install')).toMatchObject({ state: 'downloading' })
    await expect.poll(state).toBe('failed')
    expect(await readFile(installed, 'utf8')).toBe('the running version')
    const cache = join(env.XDG_CACHE_HOME, 'gladoffice-updater', 'pending')
    expect((await readdir(cache)).filter((file) => file.endsWith('.AppImage'))).toEqual([])
    expect(await readdir(join(work, 'installed'))).toEqual([NAME])

    await sign(NEW_PACKAGE)
    expect(await invoke(launched.page, 'updates_check')).toEqual(offered)
    const exited = new Promise((done) => launched.app.process().once('exit', done))
    await invoke(launched.page, 'updates_install')
    await exited
    expect(await readFile(installed)).toEqual(NEW_PACKAGE)
    await expect.poll(() => existsSync(`${installed}.ran`)).toBe(true)
    expect(local.asked).toContain(`/${NAME}.minisig`)
  } finally {
    await launched.close()
    local.server.close()
    await rm(work, { recursive: true, force: true })
  }
})

test('Update now with an unsaved tab asks first: Cancel keeps the app, Discard changes installs', async () => {
  const { work, local, env, installed, sign } = await setUp()
  const notes = join(work, 'notes.txt')
  await writeFile(notes, 'first')
  const launched = await launchApp([], [], undefined, env)
  const { app, page } = launched
  try {
    await stubDialogs(app)
    await homeReady(page)
    await editText(app, page, notes, ' second')
    await invoke(page, 'updates_set_mode', { mode: 'notify' })
    await sign(NEW_PACKAGE)
    await invoke(page, 'updates_check')

    await invoke(page, 'updates_install')
    await answerClose(page, 'notes.txt', 'Cancel')
    await expect(page.locator('#close-dialog')).toBeHidden()
    await page.waitForTimeout(1_000)
    await expect(page.locator('.tab.is-dirty')).toHaveCount(1)
    expect(await readFile(installed, 'utf8')).toBe('the running version')

    const exited = new Promise((done) => app.process().once('exit', done))
    await invoke(page, 'updates_install')
    await answerClose(page, 'notes.txt', 'Discard changes')
    await exited
    expect(await readFile(installed)).toEqual(NEW_PACKAGE)
    expect(await readFile(notes, 'utf8')).toBe('first')
  } finally {
    // close() knows when the app has quit by itself (Playwright forgets its process then)
    await launched.close()
    local.server.close()
    await rm(work, { recursive: true, force: true })
  }
})
