// SPDX-License-Identifier: Apache-2.0
// Thumbnails of the designs in Recent files (docs/spec/shell.md, Recent files): drawn in
// this browser, one at a time, once per version of a file, and kept in browser storage.
import { platform, type DesignBlank, type RecentFile } from '@gladoffice/platform'
import { gladKind, learnGladKind, namesNoKind } from './file-kind'

/** what a design's bytes were read for */
interface Drawn {
  /** a small image, as a data URL; none for a deck or a design too large to draw */
  url?: string
  /** its kind; undefined when the package names none, absent in an entry of an older app */
  kind?: DesignBlank['kind']
}
export interface CachedThumbnail extends Drawn {
  /** the version of the file it shows */
  stamp: string
}
export interface ThumbnailCache {
  load(): Promise<Record<string, CachedThumbnail>>
  save(entries: Record<string, CachedThumbnail>): Promise<void>
}

/** Larger designs keep the file-type tile: drawing them would take too long. */
const THUMBNAIL_MAX_BYTES = 20 * 1024 * 1024
const stampOf = (file: RecentFile) => `${file.lastModified}:${file.size}`

export class Thumbnails {
  #entries?: Promise<Record<string, CachedThumbnail>>
  #queue: Promise<unknown> = Promise.resolve()
  /** versions that could not be drawn: not tried again in this session */
  #failed = new Map<string, Drawn>()

  constructor(
    private readonly read: (id: string) => Promise<Uint8Array | undefined>,
    private readonly render: (bytes: Uint8Array) => Promise<string>,
    private readonly cache: ThumbnailCache,
    private readonly maxBytes = THUMBNAIL_MAX_BYTES,
  ) {}

  #load(): Promise<Record<string, CachedThumbnail>> {
    return (this.#entries ??= this.cache.load().catch(() => ({})))
  }

  /**
   * A design's thumbnail and kind; the file is read only when no stored entry shows this
   * version. Without a `url` the tile stays.
   */
  get(file: RecentFile): Promise<Drawn> {
    const small = file.size <= this.maxBytes
    if (!/\.glad$/i.test(file.name) || !(small || namesNoKind(file.head)))
      return Promise.resolve({})
    const stamp = stampOf(file)
    const run = async (): Promise<Drawn> => {
      const entries = await this.#load()
      const cached = entries[file.id]
      if (cached?.stamp === stamp && ('kind' in cached || !namesNoKind(file.head))) return cached
      const key = `${file.id}@${stamp}`
      const failed = this.#failed.get(key)
      if (failed) return failed
      const drawn: Drawn = {}
      try {
        const bytes = await this.read(file.id)
        // removed meanwhile, in another window
        if (!bytes) return drawn
        await learnGladKind(bytes)
        drawn.kind = gladKind(bytes)
        // a Slides deck keeps its tile: its slides draw from masters only its editor has
        if (small && drawn.kind !== 'deck') drawn.url = await this.render(bytes)
        entries[file.id] = { stamp, ...drawn }
        await this.cache.save(entries).catch(() => {})
      } catch {
        this.#failed.set(key, drawn)
      }
      return drawn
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
    async (id) => (await platform.files.get(id))?.bytes,
    async (bytes) => (await import('./artboard-thumbnail')).designThumbnail(bytes),
    {
      load: () => platform.settings.get<Record<string, CachedThumbnail>>('shell.thumbnails', {}),
      save: (entries) => platform.settings.set('shell.thumbnails', entries),
    },
  ))
}
