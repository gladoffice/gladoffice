// SPDX-License-Identifier: Apache-2.0
// The default picture loader, in a module of its own: the page reads the save worker's
// pictures with it, without the exporter (open.ts).
import { fromBase64 } from '@gladoffice/platform/base64'

/**
 * Image bytes for a `src`. null: no such picture, it is left out (and named in the notice). A
 * rejection: it could not be loaded now (offline), so the save or export fails and none is lost.
 */
export type LoadImage = (src: string) => Promise<{ bytes: Uint8Array; ext: string } | null>

export const EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tiff'])

/** `data:` URLs decode here; the host supplies everything else (no network by default). */
export const loadDataUrl: LoadImage = async (src) => {
  const m = /^data:image\/([a-z+]+);base64,([A-Za-z0-9+/=]+)$/i.exec(src)
  const ext = m?.[1]!.toLowerCase().replace('jpeg', 'jpg')
  if (!m || !ext || !EXTENSIONS.has(ext)) return null
  try {
    return { bytes: fromBase64(m[2]!), ext }
  } catch {
    return null
  }
}
