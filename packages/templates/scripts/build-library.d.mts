// SPDX-License-Identifier: MIT
// Types for build-library.mjs (run by Node).
import type { ConceptSet } from './picture-records.mjs'

export const TEMPLATES_ROOT: string
export function libraryPaths(
  root?: string,
): Record<
  | 'manifest'
  | 'library'
  | 'listed'
  | 'subjectList'
  | 'subjects'
  | 'img'
  | 'templates'
  | 'index'
  | 'styles'
  | 'concepts'
  | 'mediums'
  | 'styleData',
  string
>
export const INDEX_FILE_BUDGET: number
export const NAME_LANGS: readonly string[]
export function librarySources(root?: string): {
  listed: Record<string, string>
  subjects: Record<string, string>
  mediums: Record<string, string>
  styleMediums: Record<string, string>
  subjectOf?: (text: string | undefined) => string | undefined
  concepts?: ConceptSet
}
export function similarSubjectsOf(root?: string): ((id: string) => string[]) | undefined
export function readTemplates(
  root?: string,
): { id: string; styles?: string[]; pages: { elements: unknown[] }[] }[]
export function hashFiles(
  dir: string,
  names: string[],
): Promise<Map<string, { sha256: string; bytes: number }>>
export function buildLibrary(options?: {
  root?: string
  all?: boolean
  check?: boolean
  measure?: (
    dir: string,
    items: { name: string; prompt?: string }[],
  ) => Promise<
    (
      | { name: string; palette: string[]; textSide: string; cutout: boolean }
      | { name: string; error: string }
    )[]
  >
  templates?: object[]
  log?: (line: string) => void
}): Promise<{
  pictures: number
  measured: number
  stale: number
  changed: boolean
  times: Record<string, number>
}>
export function writeLibraryIndex(root?: string, templates?: object[]): string[]
