// SPDX-License-Identifier: Apache-2.0
// Smart Denoise in the desktop app (docs/spec/image-editor.md, Smart Denoise; docs/spec/desktop.md,
// What the app carries): the app carries no model, so its first use downloads the model's pieces
// from our site's `models/<sha>/` under the app page's CSP and cross-origin isolation, through the
// main process's request guard and the offline store, which checks each piece against the build's
// pinned list. A local stand-in for the site serves the pieces, cut from the `denoise` pack in the
// order the build lists them: no network, no deployed site. Needs the desktop build
// (`node apps/desktop/scripts/app-web.mjs --desktop`) with the pack; skips without them.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test } from '@playwright/test'
import { noisyTga, openSmartDenoise, roughness } from '../web/denoise-helpers'
import { editor, repoRoot as repo } from '../web/helpers'
import { closeUpdateQuestion } from './desktop-helpers'
import { launchApp, type Launched } from './electron'

const MODEL = join(repo, 'packages', 'cutout', 'denoise', 'nafnet-sidd-w32_fp16.onnx')
const dist = process.env.GLADOFFICE_DIST ?? join(repo, 'dist')
const list = join(dist, 'desktop-offline.json')
const SLOW = 240_000

test.setTimeout(300_000)

type Piece = { url: string; size: number; sha256: string }

// cut in the order the build lists the pieces, as the deploy cuts them; empty in a build
// that lists no denoise model
function modelPieces(): Map<string, Buffer> {
  const pinned = Object.keys(
    (JSON.parse(readFileSync(list, 'utf8')) as { files: Record<string, unknown> }).files,
  )
  const cutout = join(dist, 'cutout')
  const listed = (existsSync(cutout) ? readdirSync(cutout) : [])
    .map((hash) => join(cutout, hash, 'downloads.json'))
    .filter(existsSync)
    .map(
      (file) =>
        (JSON.parse(readFileSync(file, 'utf8')) as Record<string, Piece[]>)[basename(MODEL)],
    )
    .find(Boolean)
  const model = readFileSync(MODEL)
  const served = new Map<string, Buffer>()
  let at = 0
  for (const { url, size, sha256 } of listed ?? []) {
    const bytes = model.subarray(at, at + size)
    if (createHash('sha256').update(bytes).digest('hex') !== sha256)
      throw new Error(`The denoise pack differs from the one ${dist} was built with: rebuild it`)
    const key = pinned.find((pin) => pin.endsWith(`/${url}`))
    if (key) served.set(key, bytes)
    at += size
  }
  return served
}

let launched: Launched
let server: Server
let folder: string
const pieces = new Map<string, Buffer>()
const requested: string[] = []

test.beforeAll(async () => {
  test.skip(!existsSync(MODEL), 'no denoise pack: run bun run assets:fetch')
  test.skip(!existsSync(list), `no pinned list in ${list}: build with app-web.mjs --desktop`)
  for (const [key, bytes] of modelPieces()) pieces.set(key, bytes)
  test.skip(pieces.size === 0, `the build in ${dist} lists no denoise model`)
  // http://127.0.0.1:<port>/<host>/<path>, as GLADOFFICE_OFFLINE_SOURCE asks
  server = createServer((request, response) => {
    const key = `https:/${request.url}`
    const body = pieces.get(key)
    // the app may ask for the other pinned sites' files too (fonts, pictures): not counted
    if (body) requested.push(key)
    response.writeHead(body ? 200 : 404).end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  folder = await mkdtemp(join(tmpdir(), 'gladoffice-denoise-'))
  const picture = join(folder, 'noisy.tga')
  await writeFile(picture, noisyTga())
  launched = await launchApp([], [picture], undefined, {
    GLADOFFICE_OFFLINE_SOURCE: `http://127.0.0.1:${port}/`,
  })
})

test.afterAll(async () => {
  await launched?.close()
  server?.close()
  if (folder) await rm(folder, { recursive: true, force: true })
})

test('smart denoise downloads its model from our site in the app, checked and kept', async () => {
  const { page } = launched
  await expect(page.locator('.tab[aria-selected="true"]')).toContainText('noisy')
  await closeUpdateQuestion(page)
  const root = await editor(page, 'image')
  const dialog = await openSmartDenoise(root)
  expect(dialog, 'the desktop build has the denoise pack').not.toBeNull()

  // SLOW: 59 MB through the store, then the model's first run on WebAssembly
  await expect(dialog!.locator('[data-upscale-apply]')).toBeEnabled({ timeout: SLOW })
  await expect(dialog!.locator('[data-upscale-status]')).toHaveAttribute(
    'data-upscale-status',
    'ready',
  )
  expect(requested.sort()).toEqual([...pieces.keys()].sort())
  const kept = await page.evaluate(async () =>
    (await (await caches.open('gladoffice-models')).keys()).map((request) => request.url),
  )
  expect(kept.sort()).toEqual([...pieces.keys()].sort())

  const canvas = root.locator('[data-pe-canvas]')
  const noisy = await roughness(canvas)
  await dialog!.locator('[data-upscale-apply]').click()
  await expect(root.locator('[data-pe-panel="history"]').getByRole('button')).toHaveText(
    ['Open', 'Smart Denoise'],
    { timeout: SLOW },
  )
  await expect.poll(() => roughness(canvas)).toBeLessThan(noisy / 2)
})
