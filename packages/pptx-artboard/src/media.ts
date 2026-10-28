// SPDX-License-Identifier: Apache-2.0
// Video and audio (docs/spec/editors.md, Video and audio): the media element's bytes for
// export, and an embedded PowerPoint clip as a media element.
import { createMedia, MEDIA_TYPES, type MediaElement } from '@gladoffice/artboard/model'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'

/** The bytes behind a data URL, or a blob URL in the browser. */
export async function urlBytes(src: string): Promise<Uint8Array | null> {
  const m = /^data:[^;,]+(?:;[^;,]+)*;base64,(.*)$/s.exec(src)
  if (m) return fromBase64(m[1]!)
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
