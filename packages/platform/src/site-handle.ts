// SPDX-License-Identifier: Apache-2.0
// A file another website sent, as a file handle (docs/spec/open-api.md, 3).
import { PlatformError } from './errors'
import { handleRecords } from './handle-records'
import type { BrowserFileHandle, PlatformStorage, StoredHandle } from './storage-types'

/** What is kept of it, with the handles of the files on disk. */
export interface SiteFile {
  /** the website's origin */
  site: string
  /** names the channel to the page that has the link to the website */
  nonce: string
  name: string
}

/** The shell's side: resolves once the website has the bytes. An editor frame has none. */
export type SiteSend = (to: SiteFile, bytes: Uint8Array<ArrayBuffer>) => Promise<void>

let send: SiteSend | undefined
export function setSiteSend(next: SiteSend | undefined): void {
  send = next
}

const siteOf = (handle: unknown) => (handle as { site?: SiteFile } | undefined)?.site

/** `content`: the file as it was sent; a stored handle has none, and is never read. */
export function siteHandle(site: SiteFile, content?: File): BrowserFileHandle {
  const handle: BrowserFileHandle & { site: SiteFile } = {
    name: site.name,
    site,
    writeOnly: true,
    async getFile() {
      if (content) return content
      throw new PlatformError('A website sent this file once.', 'read-denied', 'Read file')
    },
    isSameEntry: async (other) => siteOf(other)?.nonce === site.nonce,
    async createWritable() {
      let pending = new Uint8Array()
      return {
        write: async (bytes) => void (pending = bytes),
        async close() {
          if (!send) throw new Error('No website can be reached from here.')
          await send(site, pending)
        },
      }
    },
  }
  return handle
}

/** The browser's storage, which keeps such a handle as its `SiteFile`. */
export const siteRecords = (inner: PlatformStorage): PlatformStorage =>
  handleRecords(
    inner,
    (entry) => {
      const site = siteOf(entry.handle)
      return site ? { id: entry.id, site } : entry
    },
    (value) => {
      const { id, site } = value as { id: string; site?: SiteFile }
      return site ? { id, handle: siteHandle(site) } : (value as StoredHandle)
    },
  )
