// SPDX-License-Identifier: Apache-2.0
/**
 * The seam to the DjVu decoder (`@gladoffice/djvu`, docs/spec/viewers.md, Fixed-page
 * documents › DjVu): its API as the spec gives it, and the one place that loads it.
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

/**
 * `openDjvu`; throws an Error whose name or message says "indirect" for a document whose
 * pages are in other files
 */
export type OpenDjvu = (bytes: Uint8Array) => DjvuDecoded | Promise<DjvuDecoded>

/**
 * Loads the decoder, inside the DjVu worker only.
 *
 * LEAD: when `packages/djvu` is merged, replace this body with
 *   `return (await import('@gladoffice/djvu')).openDjvu`
 * and add `"@gladoffice/djvu": "*"` to this package's dependencies. This is the only place
 * that names the decoder.
 */
export async function loadDecoder(): Promise<OpenDjvu> {
  throw new Error('The DjVu decoder is not part of this build yet.')
}
