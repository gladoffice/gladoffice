// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync } from 'node:fs'
import { extname, isAbsolute, resolve } from 'node:path'
import { MAX_REMOTE_IMAGE_BYTES, fetchRemoteImage, readBodyCapped } from '../remote-image'
import { stripPictureMetadata } from '@gladoffice/ooxml-repair/picture'
import { assertAllowed, isAllowed, type PathContext } from '../fs'
import { imageSize } from './image-size'
import { officePicture } from './picture-convert'

interface ImageSource {
  bytes: Uint8Array
  ext: string
  mime: string | null
  /** the picture as it came, before a WebP or AVIF became PNG or JPEG */
  original: Uint8Array
}

/**
 * Image bytes for a spec or op field: a data: URL, an http(s) URL gladoffice
 * downloads, or a local path (absolute, else relative to the current directory
 * and then to the file the reference came from).
 */
/** Same byte budget as remote image downloads; checked on the encoded text
 *  (x4/3) before a single byte is allocated. */
const MAX_DATA_URL_BASE64_CHARS = Math.ceil((MAX_REMOTE_IMAGE_BYTES * 4) / 3)

export async function readImageSource(
  url: string,
  ctx: PathContext,
  baseDir?: string,
): Promise<ImageSource | null> {
  if (url.startsWith('data:')) {
    const m = /^data:image\/([a-z0-9.+-]+);base64,(.*)$/is.exec(url)
    if (!m) return null
    // Size the base64 text before decoding it: Buffer.from allocated the full
    // payload first (measured: a 400 MB data URL peaked at ~1 GB RSS before
    // any cap ran). base64 inflates by 4/3, so the encoded length is checked
    // against the same byte budget the remote branch enforces after decoding.
    if (m[2]!.length > MAX_DATA_URL_BASE64_CHARS) return null
    const bytes = new Uint8Array(Buffer.from(m[2]!, 'base64'))
    return withType(bytes, m[1]!.toLowerCase())
  }
  if (/^https?:\/\//i.test(url)) {
    const resp = await fetchRemoteImage(url)
    if (!resp || !resp.ok) return null
    // too large, timed out or cut off: not downloadable, like a failed request
    const bytes = await readBodyCapped(resp, MAX_REMOTE_IMAGE_BYTES).catch(() => null)
    if (!bytes) return null
    const declared = (resp.headers.get('content-type') ?? '').split('/')[1]?.split(';')[0] ?? ''
    return withType(bytes, declared)
  }
  const candidates = isAbsolute(url)
    ? [url]
    : [resolve(ctx.cwd, url), ...(baseDir ? [resolve(baseDir, url)] : [])]
  // only candidates inside the roots are looked at; with none, the first is refused
  const allowed = candidates.filter((p) => isAllowed(p, ctx.env))
  if (!allowed.length) assertAllowed(candidates[0]!, ctx.env, 'read')
  const path = allowed.find((p) => existsSync(p))
  if (!path) return null
  const bytes = new Uint8Array(readFileSync(path))
  return withType(bytes, extname(path).slice(1).toLowerCase())
}

/** What an op puts into a file goes without its camera data (docs/spec/office-hidden-data.md).
 * Sniffed type wins over what the name or header claims (a .jpg holding PNG bytes is common).
 * WebP and AVIF become PNG or JPEG for the Office file (picture-convert.ts). */
async function withType(read: Uint8Array, declared: string): Promise<ImageSource> {
  const source = stripPictureMetadata(read)
  const bytes = await officePicture(source)
  const mime = imageSize(bytes)?.mime ?? null
  const ext =
    mime === 'image/png'
      ? 'png'
      : mime === 'image/jpeg'
        ? 'jpg'
        : mime === 'image/gif'
          ? 'gif'
          : declared === 'jpeg'
            ? 'jpg'
            : declared || 'png'
  return { bytes, ext, mime, original: source }
}
