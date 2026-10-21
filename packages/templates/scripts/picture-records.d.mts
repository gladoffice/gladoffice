// SPDX-License-Identifier: MIT
// Types for picture-records.mjs (plain JavaScript, run by Node and bundled by the shell).
import type { TextSide } from './picture-measure.mjs'

export interface PictureUse {
  roles: Set<string>
  decos: Set<string>
  styles: Set<string>
  templates: Set<string>
}

/** One record of `assets/library.json` (IMAGES.md §12). */
export interface LibraryRecord {
  sha256: string
  bytes: number
  aspect: number
  palette: string[]
  textSide: TextSide
  cutout?: true
  styles: string[]
  subjectSentence?: string
  subject?: string
  flags?: string[]
  thumb?: true
  library?: false
  reason?: 'role' | 'decoration' | 'kind' | 'listed' | 'unused'
}

export interface LibrarySources {
  listed?: Record<string, string>
  subjects?: Record<string, string>
  subjectOf?: (sentence: string | undefined, name: string) => string | undefined
}

/** A row of a browser index shard: `[name, styles, aspect × 100, textSide, flags, subject]`. */
export type IndexRow = [string, number[], number, number, number, number]

/** `library/index.json` */
export interface IndexHead {
  version: number
  sides: TextSide[]
  styles: string[]
  shard: number[]
  shards: string[]
  subjects: string[]
  /** for each subject, the positions of its similar subjects */
  similar: number[][]
}

export const LIBRARY_VERSION: number
export const LIBRARY_REASONS: readonly string[]
export const NON_LIBRARY_KINDS: readonly string[]
export const NON_LIBRARY_ROLES: readonly string[]
export const INDEX_VERSION: number
export const INDEX_FLAGS: Readonly<{ cropSquareTight: number; cutout: number; thumb: number }>
export const OTHER_SHARD: string
export function pictureUses(
  templates: Iterable<{ id: string; styles?: string[]; pages: { elements: unknown[] }[] }>,
): Map<string, PictureUse>
export function derivedFields(
  name: string,
  asset: Record<string, unknown>,
  use: PictureUse | undefined,
  sources?: LibrarySources,
): Partial<LibraryRecord>
export function libraryRecord(
  file: { sha256: string; bytes: number; width: number; height: number },
  measured: { palette: string[]; textSide: TextSide; cutout?: boolean },
  derived: Partial<LibraryRecord>,
): LibraryRecord
export function measuredOf(record: LibraryRecord): {
  palette: string[]
  textSide: TextSide
  cutout: boolean
}
export function serializeLibrary(library: {
  measure: number
  pictures: Record<string, LibraryRecord>
}): string
export function inLibrary(record: { library?: boolean }): boolean
export function libraryCutout(library: {
  pictures: Record<string, { cutout?: boolean }>
}): (src: unknown) => boolean
export function checkLibrary(
  manifest: Record<string, Record<string, unknown>>,
  library: { version: number; measure: number; pictures: Record<string, LibraryRecord> },
  uses: Map<string, PictureUse>,
  options: LibrarySources & { measure: number },
): string[]
export function libraryIndex(
  pictures: Record<string, LibraryRecord>,
  styles: { id: string; group: string }[],
  similarSubjects?: (subject: string) => string[],
): Record<string, unknown>
export function serializeExclusions(listed: Record<string, string>): string
