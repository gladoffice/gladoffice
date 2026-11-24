// SPDX-License-Identifier: Apache-2.0
/**
 * `.glad` packages for the E2E specs (docs/spec/editors/design.md, The .glad file). The
 * specs keep their documents as JSON; `gladBytes` zips one as the editor saves it (a stored
 * `mimetype` first, the stored `kind` when the document names one, a deflated
 * `document.json` with `schema: 4`; media may stay inline as `data:` URLs, which the reader
 * accepts). `gladDocument` reads a saved or downloaded package with the editor's own reader,
 * so every default the writer left out is filled back; `gladText` is its raw
 * `document.json`.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import { readGlad } from '../../packages/artboard/src/export/glad-package'
import { parseGladOfficeFile } from '../../packages/artboard/src/export/gladoffice-file'
import type { ArtboardDocument } from '../../packages/artboard/src/types'

export const GLAD_MIME = 'application/vnd.gladoffice.design+zip'
const KINDS = new Set(['deck', 'design', 'site', 'app', 'video'])

/** the document as `.glad` bytes */
export function gladBytes(doc: object): Buffer {
  const kind = (doc as { kind?: unknown }).kind
  const files: Zippable = { mimetype: [strToU8(GLAD_MIME), { level: 0 }] }
  if (typeof kind === 'string' && KINDS.has(kind)) files.kind = [strToU8(kind), { level: 0 }]
  const json = JSON.stringify({ ...doc, schema: 4 })
  // a field the reader refuses fails the spec here, naming its path (Strict fields)
  parseGladOfficeFile(json)
  files['document.json'] = [strToU8(json), { level: 6 }]
  return Buffer.from(zipSync(files, { mtime: new Date(1980, 0, 1) }))
}

/** a package's `document.json` as written: defaults left out, media as `media/…` paths */
export function gladText(bytes: Uint8Array): string {
  const json = unzipSync(bytes, { filter: (file) => file.name === 'document.json' })[
    'document.json'
  ]
  if (!json) throw new Error('not a .glad package: no document.json')
  return strFromU8(json)
}

/** a package as the editor reads it: every default filled back, media as `data:` URLs */
export const gladDocument = (bytes: Uint8Array): Promise<ArtboardDocument> => readGlad(bytes)

/** a shape's box without its shape fields: the start of a group or another type in a spec */
export function groupBox<T extends object>(shape: T): Omit<T, 'shapeId' | 'fill' | 'strokeWidth'> {
  const { shapeId: _s, fill: _f, strokeWidth: _w, ...box } = shape as T & Record<string, unknown>
  return box as Omit<T, 'shapeId' | 'fill' | 'strokeWidth'>
}
