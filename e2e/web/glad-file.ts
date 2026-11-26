// SPDX-License-Identifier: Apache-2.0
/**
 * `.glad` packages for the E2E specs (docs/spec/editors/design.md, The .glad file). The
 * specs keep their documents as JSON in the model's shape; `gladBytes` zips one as the
 * editor saves it (a stored `mimetype` first, the stored `kind` when the document names one,
 * then `document.json` with `schema: 6` and each page's `pages/<name>.json`; media may stay
 * inline as `data:` URLs, which the reader accepts). `gladDocument` reads a saved or
 * downloaded package with the editor's own reader, so every default the writer left out is
 * filled back; `gladText` is its raw JSON files.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { gladJsonEntries, readGlad } from '../../packages/artboard/src/export/glad-package'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'
import type { ArtboardDocument } from '../../packages/artboard/src/types'

export const GLAD_MIME = 'application/vnd.gladoffice.design+zip'
const KINDS = new Set(['deck', 'design', 'site', 'app', 'video'])

/** the document as `.glad` bytes */
export function gladBytes(doc: object): Buffer {
  const kind = (doc as { kind?: unknown }).kind
  const files: Zippable = { mimetype: [strToU8(GLAD_MIME), { level: 0 }] }
  if (typeof kind === 'string' && KINDS.has(kind)) files.kind = [strToU8(kind), { level: 0 }]
  // a field the reader refuses fails the spec here, naming its path (Strict fields)
  parseGladOfficeFile(JSON.stringify({ ...doc, schema: 6 }))
  for (const [path, text] of gladJsonEntries({ ...doc, schema: 6 } as ArtboardDocument))
    files[path] = [strToU8(text), { level: 6 }]
  return Buffer.from(zipSync(files, { mtime: new Date(1980, 0, 1) }))
}

/**
 * a package's JSON files as written (defaults left out, media as `media/…` paths), each on
 * one line without spaces, `document.json` first and then the pages in their order
 */
export function gladText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (file) => file.name.endsWith('.json') })
  const document = files['document.json']
  if (!document) throw new Error('not a .glad package: no document.json')
  const compact = (data: Uint8Array) => JSON.stringify(JSON.parse(strFromU8(data)))
  const pages = (JSON.parse(strFromU8(document)) as { pages?: unknown }).pages
  const names = Array.isArray(pages) ? pages.map((name) => `pages/${String(name)}.json`) : []
  return [document, ...names.map((path) => files[path]).filter((data) => !!data)]
    .map((data) => compact(data!))
    .join('\n')
}

/** a package's `document.json`, parsed */
export function gladDocumentJson(bytes: Uint8Array): Record<string, unknown> {
  return JSON.parse(gladText(bytes).split('\n')[0]!) as Record<string, unknown>
}

/** a package as the editor reads it: every default filled back, media as `data:` URLs */
export const gladDocument = (bytes: Uint8Array): Promise<ArtboardDocument> => readGlad(bytes)

/** a shape's box without its shape fields: the start of a group or another type in a spec */
export function groupBox<T extends object>(shape: T): Omit<T, 'shapeId' | 'fill' | 'strokeWidth'> {
  const { shapeId: _s, fill: _f, strokeWidth: _w, ...box } = shape as T & Record<string, unknown>
  return box as Omit<T, 'shapeId' | 'fill' | 'strokeWidth'>
}
