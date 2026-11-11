// SPDX-License-Identifier: Apache-2.0
/**
 * The book both writers take (docs/spec/viewers.md, E-book): metadata, a cover, the
 * chapters as XHTML documents and the files they use, and the table of contents. Paths
 * are relative to the book's content folder and use no `..`: a chapter `chapter-1.xhtml`
 * shows `images/1.png` as `<img src="images/1.png"/>`. DOM-free.
 */

export interface BookFile {
  /** the path inside the book, e.g. `images/1.png` or `style.css` */
  href: string
  mediaType: string
  bytes: Uint8Array
}

export interface BookChapter {
  /** the path inside the book, e.g. `chapter-1.xhtml` */
  href: string
  title: string
  /** a whole XHTML document (`<html xmlns="http://www.w3.org/1999/xhtml">…`) */
  xhtml: string
}

export interface TocEntry {
  label: string
  /** a chapter's href, optionally with `#id` */
  href: string
  children?: TocEntry[]
}

export interface BookMetadata {
  title: string
  authors: string[]
  /** BCP 47, e.g. `en` */
  language: string
  /** a stable identifier, e.g. `urn:uuid:…` */
  identifier: string
  publisher?: string
  description?: string
  /** ISO 8601 date */
  date?: string
}

export interface Book {
  metadata: BookMetadata
  /** the cover picture, also listed in `files` when a chapter shows it */
  cover?: BookFile
  chapters: BookChapter[]
  /** pictures and stylesheets the chapters use */
  files: BookFile[]
  toc: TocEntry[]
  /** comic pages: each chapter is one picture */
  fixedLayout?: boolean
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}

/** text for XML content and attribute values */
export const escapeXml = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!)

/** a chapter document from its body markup (already XHTML) */
export function xhtmlDocument(
  title: string,
  body: string,
  options: { lang?: string; stylesheets?: string[] } = {},
): string {
  const lang = options.lang
    ? ` xml:lang="${escapeXml(options.lang)}" lang="${escapeXml(options.lang)}"`
    : ''
  const links = (options.stylesheets ?? [])
    .map((href) => `<link rel="stylesheet" type="text/css" href="${escapeXml(href)}"/>`)
    .join('')
  return (
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n` +
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"${lang}>` +
    `<head><meta charset="utf-8"/><title>${escapeXml(title)}</title>${links}</head>` +
    `<body>${body}</body></html>\n`
  )
}

/** the file extension a picture's media type is written with */
export function extensionFor(mediaType: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'image/svg+xml': 'svg',
    'image/avif': 'avif',
    'text/css': 'css',
    'application/xhtml+xml': 'xhtml',
  }
  return map[mediaType] ?? 'bin'
}

/** a picture's media type from its first bytes, else from its name */
export function sniffMediaType(bytes: Uint8Array, name = ''): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg'
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'image/png'
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  if (bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)
    return 'image/webp'
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70)
    return 'image/avif'
  const ext = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase()
  const byExt: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    avif: 'image/avif',
    css: 'text/css',
  }
  return (ext && byExt[ext]) || 'application/octet-stream'
}
