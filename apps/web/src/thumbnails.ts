// SPDX-License-Identifier: Apache-2.0
// Thumbnails of the designs in Recent files (docs/spec/shell.md, Recent files): drawn in
// this browser, one at a time, once per version of a file, and kept in browser storage.
import { platform, type OfficeFile } from '@gladoffice/platform'

export interface CachedThumbnail {
  /** the version of the file it shows */
  stamp: string
  /** a small image, as a data URL */
  url: string
}
export interface ThumbnailCache {
  load(): Promise<Record<string, CachedThumbnail>>
  save(entries: Record<string, CachedThumbnail>): Promise<void>
}

/** Larger designs keep the file-type tile: drawing them would take too long. */
const THUMBNAIL_MAX_BYTES = 20 * 1024 * 1024
export const hasThumbnail = (file: OfficeFile, maxBytes = THUMBNAIL_MAX_BYTES) =>
  /\.glad$/i.test(file.name) && file.bytes.byteLength <= maxBytes
const stampOf = (file: OfficeFile) => `${file.lastModified}:${file.bytes.byteLength}`

export class Thumbnails {
  #entries?: Promise<Record<string, CachedThumbnail>>
  #queue: Promise<unknown> = Promise.resolve()
  /** versions that could not be drawn: not tried again in this session */
  #failed = new Set<string>()

  constructor(
    private readonly render: (file: OfficeFile) => Promise<string>,
    private readonly cache: ThumbnailCache,
    private readonly maxBytes = THUMBNAIL_MAX_BYTES,
  ) {}

  #load(): Promise<Record<string, CachedThumbnail>> {
    return (this.#entries ??= this.cache.load().catch(() => ({})))
  }

  /** The file's thumbnail, drawn if no stored one shows this version; undefined: the tile. */
  get(file: OfficeFile): Promise<string | undefined> {
    if (!hasThumbnail(file, this.maxBytes)) return Promise.resolve(undefined)
    const stamp = stampOf(file)
    const run = async () => {
      const entries = await this.#load()
      const cached = entries[file.id]
      if (cached?.stamp === stamp) return cached.url
      const key = `${file.id}@${stamp}`
      if (this.#failed.has(key)) return undefined
      try {
        const url = await this.render(file)
        entries[file.id] = { stamp, url }
        await this.cache.save(entries).catch(() => {})
        return url
      } catch {
        this.#failed.add(key)
        return undefined
      }
    }
    const result = this.#queue.then(run, run)
    this.#queue = result
    return result
  }

  /** Forget the thumbnails of files no longer in the list. */
  async prune(ids: string[]): Promise<void> {
    const keep = new Set(ids)
    const entries = await this.#load()
    const gone = Object.keys(entries).filter((id) => !keep.has(id))
    if (!gone.length) return
    for (const id of gone) delete entries[id]
    await this.cache.save(entries).catch(() => {})
  }
}

let shared: Thumbnails | undefined
/** The shell's thumbnails: drawn by the design editor's renderer, loaded on first use. */
export function designThumbnails(): Thumbnails {
  return (shared ??= new Thumbnails(
    async (file) => {
      // its charts through the capabilities the shell registers (artboard-capabilities.ts)
      const [, { designThumbnail }] = await Promise.all([
        import('./artboard-capabilities'),
        import('@gladoffice/artboard/thumbnail'),
      ])
      return designThumbnail(file.bytes)
    },
    {
      load: () => platform.settings.get<Record<string, CachedThumbnail>>('shell.thumbnails', {}),
      save: (entries) => platform.settings.set('shell.thumbnails', entries),
    },
  ))
}
