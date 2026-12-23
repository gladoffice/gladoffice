// SPDX-License-Identifier: Apache-2.0
// Offline mode (docs/spec/desktop.md, Offline mode): our sites' files, checked against the list
// pinned in the app and kept by content in `<userData>/offline/`. Plain Node and fetch types,
// so the tests run without Electron.
import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rename, stat, statfs, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { contentType } from '@gladoffice/web/config/static-headers'
import { NO_PINS, type Pins } from './offline-pins'
import { fileResponse } from './serve'

export const OFFLINE_SCHEME = 'gladoffice-offline'
export type Tier = 'essentials' | 'everything'

interface OfflineStatus {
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
export function offlineUrl(pins: Pins, url: string): string | null {
  const key = pinKey(url)
  return key && pins.find(key) >= 0 ? `${OFFLINE_SCHEME}${key.slice('https'.length)}` : null
}

/** The site's URL of an offline address. */
export function siteUrl(url: string): string {
  const { host, pathname } = new URL(url)
  return `https://${host}${pathname}`
}

/** a full-size picture's thumbnail's index, on whichever picture site has it, or -1 */
function thumbnailOf(pins: Pins, i: number): number {
  if (pins.essential(i)) return -1
  const key = pins.key(i)
  const pathname = key.slice(key.indexOf('/', 'https://'.length))
  for (const site of pins.pictures) {
    const thumb = pins.find(`${site}/thumb${pathname}`)
    if (thumb >= 0) return thumb
  }
  return -1
}

class Mismatch extends Error {}

/** the disk, or the user's quota on it, is full */
const diskFull = (error: unknown) =>
  ['ENOSPC', 'EDQUOT'].includes((error as NodeJS.ErrnoException).code ?? '')

interface Options {
  dir: string
  /** read while the window opens: the start waits only for the switch */
  list: Pins | Promise<Pins>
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
  list: Pins = NO_PINS
  /** every kept file's size is looked at: a download waits for it, a page's request does not */
  private sizesChecked: Promise<void> | undefined
  /** 1 at a pin's first index (PinBytes.first) whose file is on disk */
  private kept = new Uint8Array(0)
  private readonly pending = new Map<number, { job: Promise<void>; signal?: AbortSignal }>()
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
    const { stale, kept } = list.bytes
    await Promise.all(stale.map((name) => unlink(join(this.dir, name)).catch(() => {})))
    // a copy: the store marks what it keeps, and Pins stays as the worker read it
    this.kept = kept.slice()
    this.list = list
    this.changed(true)
    this.sizesChecked = this.dropAllCutShort()
  }

  private isKept(i: number): boolean {
    return this.kept[this.list.bytes.first[i]!] === 1
  }

  status(): OfflineStatus {
    const { list } = this
    const tiers = {
      essentials: { bytes: list.tierBytes.essentials, kept: 0 },
      everything: { bytes: list.tierBytes.everything, kept: 0 },
    }
    for (let i = 0; i < list.count; i++) {
      if (!this.isKept(i)) continue
      tiers.everything.kept += list.size(i)
      if (list.essential(i)) tiers.essentials.kept += list.size(i)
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

  /** Pin `i`'s file on disk: kept already, or downloaded, checked and kept now. */
  private keep(i: number, signal?: AbortSignal): Promise<void> {
    const first = this.list.bytes.first[i]!
    if (this.kept[first]) return Promise.resolve()
    let running = this.pending.get(first)
    if (!running) {
      const { list } = this
      const job = this.fetchFile(list.key(i), list.size(i), list.sha(i), signal)
        .then(() => {
          this.kept[first] = 1
        })
        .finally(() => this.pending.delete(first))
      running = { job, signal }
      this.pending.set(first, running)
    }
    const shared = running
    // a page waiting on a paused download's file still wants it
    if (signal || !shared.signal) return shared.job
    return shared.job.catch((error: unknown) => {
      if (!shared.signal?.aborted) throw error
      return this.keep(i)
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
        // not write(), which may write less than it was given when the disk fills up
        await file.appendFile(chunk)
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
  }

  /** A kept file is not hashed again when served; a size that no longer matches is gone. */
  private async dropCutShort(i: number): Promise<void> {
    if (!this.isKept(i)) return
    const found = await stat(join(this.dir, this.list.sha(i))).catch(() => undefined)
    if (found?.size !== this.list.size(i)) this.kept[this.list.bytes.first[i]!] = 0
  }

  private async dropAllCutShort(): Promise<void> {
    for (let i = 0; i < this.list.count; i++) if (this.kept[i]) await this.dropCutShort(i)
    this.changed(true)
  }

  /** A request to `gladoffice-offline://<host>/<path>`. */
  async serve(request: Request): Promise<Response> {
    await this.ready
    const { list } = this
    const key = pinKey(siteUrl(request.url))
    let i = key ? list.find(key) : -1
    if (i < 0) return new Response(null, { status: 404 })
    await this.dropCutShort(i)
    if (this.noNetwork && !this.isKept(i)) {
      i = thumbnailOf(list, i)
      if (i < 0 || !this.isKept(i)) return new Response(null, { status: 503 })
    }
    try {
      await this.keep(i)
    } catch (error) {
      if (error instanceof Mismatch) console.warn(error.message)
      return new Response(null, { status: 502 })
    }
    return fileResponse(join(this.dir, list.sha(i)), list.size(i), request, {
      'Content-Type': contentType(list.key(i)),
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
    await this.sizesChecked
    if (this.noNetwork) throw new Error('offline')
    const { list } = this
    const pins: number[] = []
    let missing = 0
    for (let i = 0; i < list.count; i++) {
      if ((tier === 'essentials' && !list.essential(i)) || this.isKept(i)) continue
      pins.push(i)
      missing += list.size(i)
    }
    const { bavail, bsize } = await statfs(this.dir)
    if (bavail * bsize < missing) throw new Error(`no-space:${missing - bavail * bsize}`)
    Object.assign(this, { running: tier, received: 0, missing, failed: 0 })
    this.changed(true)
    let next = 0
    let done = 0
    let full = false
    const worker = async () => {
      while (next < pins.length && !signal.aborted) {
        const i = pins[next++]!
        try {
          await this.keep(i, signal)
          done++
        } catch (error) {
          if (signal.aborted) break
          if (diskFull(error)) {
            full = true
            this.pause()
            break
          }
          this.failed++
          if (error instanceof Mismatch) console.warn(error.message)
        }
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
    if (full)
      throw new Error(
        `no-space:${pins.reduce((left, i) => left + (this.isKept(i) ? 0 : list.size(i)), 0)}`,
      )
    return { done, failed: this.failed, paused: signal.aborted }
  }

  pause(): void {
    this.controller?.abort()
  }

  /** Remove offline copy: every kept file; the settings stay. */
  async remove(): Promise<void> {
    this.pause()
    await this.ready
    const names: string[] = []
    this.kept.forEach((kept, i) => kept && names.push(this.list.sha(i)))
    this.kept.fill(0)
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
