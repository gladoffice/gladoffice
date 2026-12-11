// SPDX-License-Identifier: Apache-2.0
// WebP and AVIF pictures as PNG or JPEG for the Office files the CLI writes
// (docs/spec/architecture.md, Office compatibility on save, pictures): Node cannot decode
// them, so the local Chrome, Chromium or Edge the diagrams use draws them on a canvas,
// with the browser decoder the app's own saves use.
import {
  browserConvertPicture,
  pictureFormat,
  type ConvertPicture,
  type PixelSize,
} from '@gladoffice/ooxml-repair'
import { DiagramBrowser, findBrowser } from './diagrams'

/** One conversion run: the browser starts on the first picture and closes with `close`. */
interface PictureConverter {
  convert: ConvertPicture
  /** why pictures stayed WebP or AVIF, when some did */
  missed(): { count: number; reason: string } | null
  close(): Promise<void>
}

export function pictureConverter(
  find: () => string | null = () => findBrowser(),
  launch: (executable: string) => Promise<{
    evaluate(expression: string): Promise<unknown>
    close(): Promise<void>
  }> = (executable) => DiagramBrowser.launch(executable, async () => ''),
): PictureConverter {
  let browser: ReturnType<typeof launch> | undefined
  let count = 0
  let reason = ''
  return {
    async convert(bytes, mime, format, fit) {
      if (!browser) {
        const executable = find()
        browser = executable
          ? launch(executable)
          : Promise.reject(new Error('needs Chrome, Chromium or Edge, and none was found'))
        browser.catch((error: unknown) => {
          reason ||= executable ? `failed (${failure(error)})` : failure(error)
        })
      }
      try {
        const page = await browser
        const out = await page.evaluate(
          `(${browserConvertPicture})()(Uint8Array.from(atob(${JSON.stringify(
            Buffer.from(bytes).toString('base64'),
          )}), (c) => c.charCodeAt(0)), ${JSON.stringify(mime)}, ${JSON.stringify(format)}, ${JSON.stringify(fit)})` +
            `.then((u) => { if (!u) return null; let s = ''; for (let i = 0; i < u.length; i += 32768)` +
            ` s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) })`,
        )
        if (typeof out === 'string' && out) return new Uint8Array(Buffer.from(out, 'base64'))
        reason ||= 'failed (the browser could not read them)'
      } catch (error) {
        reason ||= `failed (${failure(error)})`
      }
      count++
      return null
    },
    missed: () => (count ? { count, reason } : null),
    async close() {
      await browser?.then((open) => open.close()).catch(() => {})
    },
  }
}

const failure = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * A picture ready for an Office part: PNG, JPEG and GIF as they are, WebP and AVIF
 * converted (an opaque lossy WebP to JPEG, else PNG); null when it cannot be converted.
 */
export async function officePictureBytes(
  bytes: Uint8Array,
  converter: Pick<PictureConverter, 'convert'>,
  /** any picture is drawn again, at most this size (pictureFit) */
  fit?: PixelSize,
): Promise<Uint8Array | null> {
  const isWebp =
    bytes.length > 12 && Buffer.from(bytes.subarray(8, 12)).toString('latin1') === 'WEBP'
  const isAvif =
    bytes.length > 12 && /^avi[fs]$/.test(Buffer.from(bytes.subarray(8, 12)).toString('latin1'))
  if (!isWebp && !isAvif && !fit) return bytes
  const mime = isWebp
    ? 'image/webp'
    : isAvif
      ? 'image/avif'
      : bytes[0] === 0xff
        ? 'image/jpeg'
        : 'image/png'
  return converter.convert(bytes, mime, pictureFormat(bytes), fit)
}

/**
 * One picture as `officePictureBytes` makes it, the browser started and closed for it
 * (a picture an op inserts); the bytes unchanged when they cannot be converted.
 */
export async function officePicture(bytes: Uint8Array, fit?: PixelSize): Promise<Uint8Array> {
  const converter = pictureConverter()
  try {
    return (await officePictureBytes(bytes, converter, fit)) ?? bytes
  } finally {
    await converter.close()
  }
}
