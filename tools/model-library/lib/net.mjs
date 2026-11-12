// SPDX-License-Identifier: Apache-2.0
/**
 * Polite downloads for the model library's import tool (docs/spec/scene3d.md, Model
 * library): one request at a time, a generic User-Agent and nothing about who runs it,
 * a file already downloaded is kept, and HTTP 403 or 429 stops the run.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export const USER_AGENT = 'model-library-import'
/** pause between requests, ms */
const PAUSE = 400

export class StopError extends Error {}

let last = 0
async function polite() {
  const wait = last + PAUSE - Date.now()
  if (wait > 0) await new Promise((done) => setTimeout(done, wait))
  last = Date.now()
}

/** A request; 403 and 429 throw StopError, any other failure an Error. */
export async function request(url, { headers = {}, cookies } = {}) {
  await polite()
  const all = { 'User-Agent': USER_AGENT, ...headers }
  if (cookies?.size) all.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ')
  const response = await fetch(url, { headers: all, redirect: 'follow' })
  if (cookies)
    for (const line of response.headers.getSetCookie?.() ?? []) {
      const [pair] = line.split(';')
      const at = pair.indexOf('=')
      if (at > 0) cookies.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim())
    }
  if (response.status === 403 || response.status === 429)
    throw new StopError(`${url}: HTTP ${response.status}; stopping, try again later`)
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`)
  return response
}

export async function getText(url, options) {
  return (await request(url, options)).text()
}

export async function getJson(url, options) {
  return (await request(url, options)).json()
}

const md5 = (bytes) => createHash('md5').update(bytes).digest('hex')

/**
 * Downloads `url` to `dest` unless it is there already (with `size` and `md5` when
 * given). Written beside it and renamed, so a run cut short leaves no partial file.
 * Returns true when it downloaded.
 */
export async function download(url, dest, { size, md5: sum, ...options } = {}) {
  if (existsSync(dest)) {
    const bytes = readFileSync(dest)
    if ((size == null || bytes.length === size) && (sum == null || md5(bytes) === sum)) return false
  }
  const bytes = Buffer.from(await (await request(url, options)).arrayBuffer())
  if (size != null && bytes.length !== size)
    throw new Error(`${url}: ${bytes.length} bytes, expected ${size}`)
  if (sum != null && md5(bytes) !== sum) throw new Error(`${url}: checksum differs`)
  mkdirSync(dirname(dest), { recursive: true })
  const part = `${dest}.part`
  writeFileSync(part, bytes)
  rmSync(dest, { force: true })
  renameSync(part, dest)
  return true
}
