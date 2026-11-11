// SPDX-License-Identifier: Apache-2.0
/**
 * Where a file opens (docs/spec/conversions.md, Unknown files): the only module that
 * decides for a file its name and type do not place. In order: the name or MIME type
 * (`kindForFile`), the magic bytes when an editor or viewer opens that format, text in
 * Code & Text whatever the extension, and the hex viewer for everything else.
 */
import { isTextFile, type EditorKind, type OfficeFile } from '@gladoffice/platform'
import { sniffMagic } from '@gladoffice/platform/magic'
import { editorChoiceFor, fileKind, kindForFile } from './file-kind'

export interface Sniffed {
  id: string
  /** the format's own name, never translated */
  label: string
  /** the editor or viewer that opens such a file on this build, if any */
  kind?: EditorKind
}

/** the format the bytes name, and the kind that opens it when one is registered */
export function sniffFile(bytes: Uint8Array): Sniffed | undefined {
  const magic = sniffMagic(bytes)
  if (!magic) return undefined
  const kind = fileKind(`x.${magic.ext}`)
  return { id: magic.id, label: magic.label, ...(kind ? { kind } : {}) }
}

export interface Route {
  kind: EditorKind
  /** set when the bytes, not the name, chose the editor: the shell says so */
  sniffed?: Sniffed
}

/**
 * The kind a file opens in, and whether its bytes chose it. Undefined only for an empty
 * file its name does not place: the shell then says it cannot open it.
 */
export function routeFile(file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>): Route | undefined {
  if (editorChoiceFor(file.name) || fileKind(file.name, file.mimeType))
    return { kind: kindForFile(file)! }
  if (!file.bytes.byteLength) return undefined
  const sniffed = sniffFile(file.bytes)
  if (sniffed?.kind) return { kind: sniffed.kind, sniffed }
  if (isTextFile(file.bytes)) return { kind: 'code' }
  return { kind: 'hex' }
}
