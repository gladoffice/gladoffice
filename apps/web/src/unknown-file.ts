// SPDX-License-Identifier: Apache-2.0
/**
 * Where a file its name and type do not place opens (docs/spec/conversions.md, Unknown
 * files): the magic bytes when an editor or viewer opens that format, text in Code & Text
 * whatever the extension, and the hex viewer for everything else. Loaded by `./route-file`
 * only for such a file, so the magic table stays out of the shell's first load (Budgets).
 */
import { isTextFile, type EditorKind, type OfficeFile } from '@gladoffice/platform'
import { sniffMagic } from '@gladoffice/platform/magic'
import { fileKind } from './file-kind'

interface Sniffed {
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

/** The kind a file with bytes and no kind by its name or type opens in. */
export async function routeUnknown(file: Pick<OfficeFile, 'bytes'>): Promise<Route> {
  const sniffed = sniffFile(file.bytes)
  if (sniffed?.kind) return { kind: sniffed.kind, sniffed }
  // UTF-8 here; legacy encodings and UTF-16 without a BOM only when it is not UTF-8
  if (isTextFile(file.bytes)) return { kind: 'code' }
  const legacy = await import('@gladoffice/platform/text-legacy')
  return { kind: legacy.isTextFile(file.bytes) ? 'code' : 'hex' }
}

/**
 * The kind a `.glad` package without a `kind` entry names in its `document.json`
 * (docs/spec/editors/design.md, The .glad file; `learnGladKind` in file-kind.ts).
 */
export async function documentKind(bytes: Uint8Array): Promise<string | undefined> {
  try {
    const { unpackPackage } = await import('@gladoffice/platform/package-folder')
    const files = unpackPackage(bytes, (name, size) => name === 'document.json' && size < 2 ** 28)
    const kind = (
      JSON.parse(new TextDecoder().decode(files.get('document.json'))) as { kind?: unknown }
    ).kind
    return typeof kind === 'string' ? kind : undefined
  } catch {
    return undefined // not readable: the editor says why when it opens the file
  }
}
