// SPDX-License-Identifier: Apache-2.0
/**
 * The shell's one table of package formats (docs/spec/gladdoc.md, Ownership), apart from the
 * readers' rules in `package-entries.ts`: the shell sets it at startup, so this module imports
 * nothing at run time and the startup loads none of the folder checks with it
 * (docs/spec/shell.md, No editor before the first open).
 */
import type { PackageFormat } from './package-entries'
import type { PackageFiles } from './package-folder'

/** A format, loaded when a save first asks for it. */
export type FormatLoader = () => Promise<PackageFormat>

let formats: Readonly<Record<string, FormatLoader>> = {}

/**
 * The shell's one table of the package formats by media type (apps/web/src/package-formats.ts),
 * each a lazy import of its codec's module: the shell writes every folder, so it, not an
 * editor's frame, says what a package lists.
 */
export function setPackageFormats(table: Readonly<Record<string, FormatLoader>>): void {
  formats = table
}

/** The format of a media type, loaded on first use; none for a media type the table lacks. */
export async function packageFormat(mimetype: string): Promise<PackageFormat | undefined> {
  return Object.hasOwn(formats, mimetype) ? formats[mimetype]!() : undefined
}

/** `packageFormat`, `unpackPackage`, `packPackage` and `sameEntries` off the page
 * (docs/spec/quality.md, Saves and opens off the page). */
export interface FolderWork {
  format(mimetype: string): PackageFormat | undefined
  unpack(bytes: Uint8Array): Promise<PackageFiles>
  /** the entries' bytes are given away, also when it fails */
  pack(files: PackageFiles): Promise<Uint8Array>
  same(disk: Uint8Array, bytes: Uint8Array): Promise<boolean>
}

let work: (() => Promise<FolderWork>) | undefined

/** The shell's worker for it. */
export function setFolderWork(load: typeof work): void {
  work = load
}

/** None where the shell set none or it cannot load: the page does the work. */
export const folderWork = async () => work?.().catch(() => undefined)
