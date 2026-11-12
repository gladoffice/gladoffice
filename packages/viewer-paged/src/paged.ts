// SPDX-License-Identifier: Apache-2.0
/**
 * One open fixed-page document, whatever its format (docs/spec/viewers.md, Fixed-page
 * documents): the page view, Save As and the agent's reader see only this interface. Each
 * format's reader is a dynamic import, loaded when a file of that format opens.
 */

/** a page's pixels for Save As: RGBA, and the resolution they were drawn at */
export interface Raster {
  width: number
  height: number
  data: Uint8ClampedArray
  dpi: number
}

export interface PagedDocument {
  format: 'djvu' | 'xps'
  pageCount: number
  /** the page's size in CSS px (1/96 inch) */
  pageSize(index: number): { width: number; height: number }
  /**
   * draws the page into `box` (sized by the view) at `scale` CSS px per page px; resolves
   * with a cleanup that empties the box and frees the page's pixels
   */
  draw(index: number, box: HTMLElement, scale: number): Promise<() => void>
  /** the page as pixels for Save As (XPS at 150 dpi, DjVu at its own up to 300 dpi) */
  raster(index: number): Promise<Raster>
  /** the page's text (DjVu hidden text, XPS `UnicodeString`s in document order) */
  text(index: number): Promise<string>
  /** releases fonts, workers and picture URLs */
  close(): void
}

/** why a file cannot be opened; the viewer turns it into the UI language */
export class PagedError extends Error {
  constructor(
    readonly reason: 'notPaged' | 'djvuIndirect' | 'xpsProtected',
    options?: ErrorOptions,
  ) {
    super(reason, options)
    this.name = 'PagedError'
  }
}

const startsWith = (bytes: Uint8Array, magic: number[]) =>
  magic.every((byte, i) => bytes[i] === byte)

/** `AT&TFORM` */
const DJVU = [0x41, 0x54, 0x26, 0x54, 0x46, 0x4f, 0x52, 0x4d]
/** a zip's local file header */
const ZIP = [0x50, 0x4b, 0x03, 0x04]
/** an OLE compound file: how a rights-managed XPS is wrapped */
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/** the format by the file's first bytes, else by its extension */
export function formatOf(bytes: Uint8Array, name: string): 'djvu' | 'xps' | null {
  if (startsWith(bytes, DJVU)) return 'djvu'
  if (startsWith(bytes, ZIP) || startsWith(bytes, OLE)) return 'xps'
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase()
  if (ext === 'djvu' || ext === 'djv') return 'djvu'
  if (ext === 'xps' || ext === 'oxps') return 'xps'
  return null
}

/** the document in `bytes`, its format's reader loaded on demand */
export async function openPaged(bytes: Uint8Array, name: string): Promise<PagedDocument> {
  const format = formatOf(bytes, name)
  if (format === 'djvu') return (await import('./djvu')).openDjvuDocument(bytes)
  if (format === 'xps') return (await import('./xps/document')).openXpsDocument(bytes)
  throw new PagedError('notPaged')
}
