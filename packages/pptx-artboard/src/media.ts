// SPDX-License-Identifier: Apache-2.0
// Video and audio (docs/spec/editors.md, Video and audio): the media element's bytes for
// export, and an embedded PowerPoint clip as a media element.
import { createMedia, MEDIA_TYPES, type MediaElement } from '@gladoffice/artboard/model'

/** bytes as base64, in chunks small enough for `String.fromCharCode` */
export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** The bytes behind a data URL, or a blob URL in the browser. */
export async function urlBytes(src: string): Promise<Uint8Array | null> {
  const m = /^data:[^;,]+(?:;[^;,]+)*;base64,(.*)$/s.exec(src)
  if (m) {
    const bin = atob(m[1]!)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  }
  if (src.startsWith('blob:'))
    return fetch(src)
      .then((r) => r.arrayBuffer())
      .then((b) => new Uint8Array(b))
      .catch(() => null)
  return null
}

/** A clip from the package (its part path) as a media element in `box`. */
export function mediaFromPart(
  part: string,
  bytes: Uint8Array,
  kind: MediaElement['kind'],
  box: { x: number; y: number; width: number; height: number },
  poster: string | undefined,
  name: string | undefined,
): MediaElement | null {
  const ext = part.split('.').pop()!.toLowerCase()
  const type = MEDIA_TYPES[ext]
  // a clip the browser cannot play stays a picture (wmv, avi …)
  if (!type) return null
  return createMedia({
    kind,
    src: `data:${type.mime};base64,${toBase64(bytes)}`,
    mimeType: type.mime,
    ...box,
    ...(poster ? { poster } : {}),
    ...(name ? { name } : {}),
  })
}
