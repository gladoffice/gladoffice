// SPDX-License-Identifier: Apache-2.0

/** A link of the PDF (a URI, or `#_pdfpageN` for a page of the file) as the slide engine names it. */
export function slideLink(href: string): string {
  const page = /^#_pdfpage(\d+)$/.exec(href)
  return page ? `slide:${Number(page[1]) - 1}` : href
}
