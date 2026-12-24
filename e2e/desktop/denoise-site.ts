// SPDX-License-Identifier: Apache-2.0
// Our site's `models/<sha>/` for the desktop specs: the `denoise` pack's model, which the app
// does not carry (docs/spec/desktop.md, What the app carries), served from this machine.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, join } from 'node:path'
import { repoRoot as repo } from '../web/helpers'

const MODEL = join(repo, 'packages', 'cutout', 'denoise', 'nafnet-sidd-w32_fp16.onnx')
const dist = process.env.GLADOFFICE_DIST ?? join(repo, 'dist')
const list = join(dist, 'desktop-offline.json')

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

export interface DenoiseSite {
  /** the app's environment: it asks this server for our sites' files */
  env: Record<string, string>
  pieces: Map<string, Buffer>
  /** the pieces asked for, in order */
  requested: string[]
  close(): void
}

/** The stand-in, or why this checkout has none (the reason a test skips). */
export async function serveDenoise(): Promise<DenoiseSite | string> {
  if (!existsSync(MODEL)) return 'no denoise pack: run bun run assets:fetch'
  if (!existsSync(list)) return `no pinned list in ${list}: build with app-web.mjs --desktop`
  const pieces = modelPieces()
  if (pieces.size === 0) return `the build in ${dist} lists no denoise model`
  const requested: string[] = []
  // http://127.0.0.1:<port>/<host>/<path>, as GLADOFFICE_OFFLINE_SOURCE asks
  const server = createServer((request, response) => {
    const key = `https:/${request.url}`
    const body = pieces.get(key)
    // the app may ask for the other pinned sites' files too (fonts, pictures): not counted
    if (body) requested.push(key)
    response.writeHead(body ? 200 : 404).end(body)
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  return {
    env: { GLADOFFICE_OFFLINE_SOURCE: `http://127.0.0.1:${port}/` },
    pieces,
    requested,
    close: () => void server.close(),
  }
}
