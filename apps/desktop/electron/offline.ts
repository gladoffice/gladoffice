// SPDX-License-Identifier: Apache-2.0
// Offline mode (docs/spec/desktop.md, Offline mode): our sites' files, checked against the list
// pinned in the app and kept by content in `<userData>/offline/`. Plain Node and fetch types,
// so the tests run without Electron.
import { createHash } from 'node:crypto'
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  stat,
  statfs,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { contentType } from '@gladoffice/web/config/static-headers'
import { fileResponse } from './serve'

export const OFFLINE_SCHEME = 'gladoffice-offline'
export type Tier = 'essentials' | 'everything'

/** `dist/desktop-offline.json` (scripts/offline-list.mjs) */
export interface OfflineList {
  version: 1
  /** the picture sites' origins: their files but thumbnails are left out of Essentials */
  pictures: string[]
  /** each pinned URL (origin and path) with its size and SHA-256 */
  files: Record<string, [number, string]>
}

export interface OfflineStatus {
  essentials: { bytes: number; kept: number }
  everything: { bytes: number; kept: number }
  noNetwork: boolean
  running: Tier | null
  received: number
  missing: number
  failed: number
}

const SETTINGS = 'settings.json'
const AT_ONCE = 6
const STATUS_MS = 250

function pinKey(url: string): string | null {
  try {
    const { protocol, origin, pathname } = new URL(url)
    return protocol === 'https:' ? origin + pathname : null
  } catch {
    return null
  }
}

/** The address a request for a pinned URL is sent to; null for any other URL. */
export function offlineUrl(list: OfflineList, url: string): string | null {
  const key = pinKey(url)
  return key && Object.hasOwn(list.files, key)
    ? `${OFFLINE_SCHEME}${key.slice('https'.length)}`
    : null
}

/** The site's URL of an offline address. */
export function siteUrl(url: string): string {
  const { host, pathname } = new URL(url)
  return `https://${host}${pathname}`
}

export function essential(list: OfflineList, key: string): boolean {
  const { origin, pathname } = new URL(key)
  return !list.pictures.includes(origin) || pathname.startsWith('/thumb/')
}

/** a full-size picture's thumbnail, on whichever picture site has it */
function thumbnailOf(list: OfflineList, key: string): string | null {
  const { origin, pathname } = new URL(key)
  if (!list.pictures.includes(origin) || pathname.startsWith('/thumb/')) return null
  return (
    list.pictures.map((site) => `${site}/thumb${pathname}`).find((thumb) => list.files[thumb]) ??
    null
  )
}

// only files named by their content count: anything else in the folder is not ours to serve
// or delete
const KEPT_NAME = /^[0-9a-f]{64}$/

/** Kept files this list no longer pins (an earlier version's), and unfinished ones. */
export function staleFiles(list: OfflineList, names: readonly string[]): string[] {
  const pinned = new Set(Object.values(list.files).map(([, sha]) => sha))
  return names.filter(
    (name) => name.endsWith('.part') || (KEPT_NAME.test(name) && !pinned.has(name)),
  )
}

class Mismatch extends Error {}

const EMPTY: OfflineList = { version: 1, pictures: [], files: {} }

interface Options {
  dir: string
  /** read while the window opens: the start waits only for the switch */
  list: OfflineList | Promise<OfflineList>
  fetcher: typeof fetch
  /** where a pinned URL is downloaded from: the site itself but in a test */
  source?: (key: string) => string
  onChange?: (status: OfflineStatus) => void
}

export class OfflineStore {
  noNetwork = false
  /** the no-network switch is read: requests may go */
  readonly switchRead: Promise<void>
  /** the list is read and the stale files are gone */
  readonly ready: Promise<void>
  list: OfflineList = EMPTY
  private readonly kept = new Set<string>()
  private readonly pending = new Map<string, { job: Promise<void>; signal?: AbortSignal }>()
  // each pin's size, content and tier, found once: status() runs every 250 ms while downloading
  private entries: { size: number; sha: string; essential: boolean }[] = []
  private controller: AbortController | undefined
  private running: Tier | null = null
  private received = 0
  private missing = 0
  private failed = 0
  private told = 0

  constructor(private readonly options: Options) {
    this.switchRead = this.readSwitch()
    this.ready = this.load()
  }

  private get dir(): string {
    return this.options.dir
  }

  private async readSwitch(): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    try {
      const settings = JSON.parse(await readFile(join(this.dir, SETTINGS), 'utf8'))
      this.noNetwork = settings.noNetwork === true
    } catch {
      // none yet
    }
  }

  private async load(): Promise<void> {
    const [list] = await Promise.all([this.options.list, this.switchRead])
    const names = await readdir(this.dir)
    // a build without the list (no sites) must not take an earlier copy for stale
    const pinned = Object.keys(list.files).length > 0
    const stale = new Set(pinned ? staleFiles(list, names) : [])
    await Promise.all([...stale].map((name) => unlink(join(this.dir, name)).catch(() => {})))
    for (const name of names) if (!stale.has(name) && KEPT_NAME.test(name)) this.kept.add(name)
    this.entries = Object.entries(list.files).map(([key, [size, sha]]) => ({
      size,
      sha,
      essential: essential(list, key),
    }))
    this.list = list
    this.changed(true)
  }

  status(): OfflineStatus {
    const tiers = { essentials: { bytes: 0, kept: 0 }, everything: { bytes: 0, kept: 0 } }
    for (const { size, sha, essential } of this.entries) {
      const kept = this.kept.has(sha) ? size : 0
      for (const tier of essential ? [tiers.essentials, tiers.everything] : [tiers.everything]) {
        tier.bytes += size
        tier.kept += kept
      }
    }
    const { noNetwork, running, received, missing, failed } = this
    return { ...tiers, noNetwork, running, received, missing, failed }
  }

  private changed(force = false): void {
    const now = Date.now()
    if (!force && now - this.told < STATUS_MS) return
    this.told = now
    this.options.onChange?.(this.status())
  }

  /** `key`'s file on disk: kept already, or downloaded, checked and kept now. */
  private keep(key: string, signal?: AbortSignal): Promise<void> {
    const [size, sha] = this.list.files[key]!
    if (this.kept.has(sha)) return Promise.resolve()
    let running = this.pending.get(sha)
    if (!running) {
      const job = this.fetchFile(key, size, sha, signal).finally(() => this.pending.delete(sha))
      running = { job, signal }
      this.pending.set(sha, running)
    }
    const shared = running
    // a page waiting on a paused download's file still wants it
    if (signal || !shared.signal) return shared.job
    return shared.job.catch((error: unknown) => {
      if (!shared.signal?.aborted) throw error
      return this.keep(key)
    })
  }

  private async fetchFile(key: string, size: number, sha: string, signal?: AbortSignal) {
    if (this.noNetwork) throw new Error('Working offline')
    const url = this.options.source?.(key) ?? key
    const response = await this.options.fetcher(url, signal ? { signal } : undefined)
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || !response.body || type.startsWith('text/html'))
      throw new Error(`Cannot load ${url}`)
    // streamed to disk while hashed: a model can be larger than the memory to spare
    const part = join(this.dir, `${sha}.part`)
    const hash = createHash('sha256')
    let length = 0
    const file = await open(part, 'w')
    try {
      for await (const chunk of response.body) {
        length += chunk.length
        if (length > size) throw new Mismatch(`${key} does not match its pin`)
        hash.update(chunk)
        await file.write(chunk)
        this.received += chunk.length
        this.changed()
      }
      await file.close()
      if (length !== size || hash.digest('hex') !== sha)
        throw new Mismatch(`${key} does not match its pin`)
    } catch (error) {
      await file.close().catch(() => undefined)
      await unlink(part).catch(() => undefined)
      throw error
    }
    await rename(part, join(this.dir, sha))
    this.kept.add(sha)
  }

  /** A kept file is not hashed again when served; a size that no longer matches is gone. */
  private async dropCutShort([size, sha]: [number, string]): Promise<void> {
    if (!this.kept.has(sha)) return
    const found = await stat(join(this.dir, sha)).catch(() => undefined)
    if (found?.size !== size) this.kept.delete(sha)
  }

  /** A request to `gladoffice-offline://<host>/<path>`. */
  async serve(request: Request): Promise<Response> {
    await this.ready
    const { list } = this
    let key = pinKey(siteUrl(request.url))
    let pin = key ? list.files[key] : undefined
    if (!key || !pin) return new Response(null, { status: 404 })
    await this.dropCutShort(pin)
    if (this.noNetwork && !this.kept.has(pin[1])) {
      const thumb = thumbnailOf(list, key)
      pin = thumb ? list.files[thumb] : undefined
      if (!thumb || !pin || !this.kept.has(pin[1])) return new Response(null, { status: 503 })
      key = thumb
    }
    try {
      await this.keep(key)
    } catch (error) {
      if (error instanceof Mismatch) console.warn(error.message)
      return new Response(null, { status: 502 })
    }
    const [size, sha] = pin
    return fileResponse(join(this.dir, sha), size, request, {
      'Content-Type': contentType(key),
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
    })
  }

  /** Every file of `tier` not kept yet; a paused download ends early and can start again. */
  download(tier: Tier): Promise<{ done: number; failed: number; paused: boolean }> {
    // codes, never text: the page says it in the user's language
    if (this.controller) return Promise.reject(new Error('running'))
    const controller = (this.controller = new AbortController())
    return this.run(tier, controller.signal).finally(() => {
      this.controller = undefined
      this.running = null
      this.changed(true)
    })
  }

  private async run(tier: Tier, signal: AbortSignal) {
    await this.ready
    if (this.noNetwork) throw new Error('offline')
    const { list } = this
    const keys = Object.keys(list.files).filter(
      (key) =>
        (tier === 'everything' || essential(list, key)) && !this.kept.has(list.files[key]![1]),
    )
    const missing = keys.reduce((sum, key) => sum + list.files[key]![0], 0)
    const { bavail, bsize } = await statfs(this.dir)
    if (bavail * bsize < missing) throw new Error(`no-space:${missing - bavail * bsize}`)
    Object.assign(this, { running: tier, received: 0, missing, failed: 0 })
    this.changed(true)
    let next = 0
    let done = 0
    const worker = async () => {
      while (next < keys.length && !signal.aborted) {
        const key = keys[next++]!
        try {
          await this.keep(key, signal)
          done++
        } catch (error) {
          if (signal.aborted) break
          this.failed++
          if (error instanceof Mismatch) console.warn(error.message)
        }
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
    return { done, failed: this.failed, paused: signal.aborted }
  }

  pause(): void {
    this.controller?.abort()
  }

  /** Remove offline copy: every kept file; the settings stay. */
  async remove(): Promise<void> {
    this.pause()
    await this.ready
    const names = [...this.kept]
    this.kept.clear()
    await Promise.all(names.map((name) => unlink(join(this.dir, name)).catch(() => {})))
    this.changed(true)
  }

  async setNoNetwork(on: boolean): Promise<void> {
    await this.ready
    this.noNetwork = on
    if (on) this.pause()
    await writeFile(join(this.dir, SETTINGS), JSON.stringify({ noNetwork: on }))
    this.changed(true)
  }
}
