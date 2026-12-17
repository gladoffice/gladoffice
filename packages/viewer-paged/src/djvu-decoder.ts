// SPDX-License-Identifier: Apache-2.0
/**
 * The seam to the DjVu decoder (`@gladoffice/djvu`, docs/spec/viewers.md, Fixed-page
 * documents › DjVu): the API the page view uses, and the one place that loads the decoder.
 */

/** a decoded page's pixels: RGBA, `width × height` */
export interface DjvuBitmap {
  width: number
  height: number
  rgba: Uint8ClampedArray | Uint8Array
}

/** what `openDjvu(bytes)` returns; any call may also answer with a promise */
export interface DjvuDecoded {
  pageCount: number
  page(index: number): { width: number; height: number; dpi: number }
  /** the page at `scale` of its own resolution (1 when left out) */
  render(index: number, scale?: number): DjvuBitmap | Promise<DjvuBitmap>
  /** the page's hidden text, '' where it has none */
  text(index: number): string | Promise<string>
}

/** why the decoder failed, kept across the worker boundary (an error's `code`) */
export type DjvuErrorCode = 'format' | 'indirect' | 'page'

/** `openDjvu`; fails with an error whose `code` is 'indirect' for pages kept in other files */
export type OpenDjvu = (bytes: Uint8Array) => DjvuDecoded | Promise<DjvuDecoded>

/** a JPEG layer (BGjp, FGjp) as RGBA, by the browser's decoder; null where there is none */
async function decodeJpeg(
  bytes: Uint8Array,
): Promise<{ width: number; height: number; rgba: Uint8Array } | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null
  try {
    const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: 'image/jpeg' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(bitmap, 0, 0)
    bitmap.close()
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height)
    return { width, height, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) }
  } catch {
    return null
  }
}

/**
 * Loads the decoder, inside the DjVu worker only. The decoder's own errors get a `code`
 * (`DjvuErrorCode`), which the worker hands on with the error's name and message.
 */
export async function loadDecoder(): Promise<OpenDjvu> {
  const { openDjvu, DjvuFormatError, DjvuIndirectError, DjvuPageError } =
    await import('@gladoffice/djvu')
  const coded = (error: unknown): unknown => {
    const code: DjvuErrorCode | undefined =
      error instanceof DjvuIndirectError
        ? 'indirect'
        : error instanceof DjvuFormatError
          ? 'format'
          : error instanceof DjvuPageError
            ? 'page'
            : undefined
    return code ? Object.assign(error as Error, { code }) : error
  }
  return (bytes) => {
    // JPEG layers decoded before a page renders, for the decoder's synchronous hook
    const jpegs = new Map<Uint8Array, { width: number; height: number; rgba: Uint8Array } | null>()
    let doc: ReturnType<typeof openDjvu>
    try {
      doc = openDjvu(bytes, { decodeJpeg: (jpeg) => findJpeg(jpegs, jpeg) ?? null })
    } catch (error) {
      throw coded(error)
    }
    return {
      pageCount: doc.pageCount,
      page: (index) => {
        try {
          const { width, height, dpi } = doc.page(index)
          return { width, height, dpi }
        } catch (error) {
          throw coded(error)
        }
      },
      async render(index, scale = 1) {
        try {
          for (const jpeg of Object.values(doc.jpegs(index)))
            if (jpeg) jpegs.set(jpeg, await decodeJpeg(jpeg))
          // the decoder reduces by whole steps: the smallest picture at least `scale` large
          return doc.render(index, Math.max(1, Math.floor(1 / Math.max(scale, 1e-3))))
        } catch (error) {
          throw coded(error)
        } finally {
          jpegs.clear()
        }
      },
      text(index) {
        try {
          return doc.text(index)
        } catch (error) {
          throw coded(error)
        }
      },
    }
  }
}

/** the decoded layer for these bytes: the decoder hands out views of the same range */
function findJpeg<T>(cache: Map<Uint8Array, T>, bytes: Uint8Array): T | undefined {
  for (const [key, value] of cache)
    if (key.buffer === bytes.buffer && key.byteOffset === bytes.byteOffset) return value
  return undefined
}
