// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// Modified by GladOffice.
import type { TemplateMeta } from '../types'

export interface SearchExtra {
  /** descriptions in every locale (stored as word bags) */
  d?: string[]
  /** i18n tags (all locales) */
  t?: string[]
  /** on-canvas text excerpt (≤200 chars) */
  x?: string
  /** derived English facet keywords */
  f?: string[]
  /** English names of its styles and looks (template-semantics.md, Styles and looks) */
  s?: string[]
  /** English names of its use cases (template-semantics.md, Uses) */
  u?: string[]
}

export interface SearchResources {
  staged?: {
    index: Uint8Array
    cjk?: () => Promise<Uint8Array>
    /** The ids in the bundled summary's file order, when the gallery ranks that summary. */
    fileIds?: string[]
    categoryTerms?: Record<string, string[]>
  }
  extras?: Record<string, SearchExtra>
  /** category id → synonyms in many languages */
  categoryTerms?: Record<string, string[]>
  /** concept (English) → terms in many languages */
  lexicon?: Record<string, string[]>
  /** style id → its English keywords and tag words, searched with a low weight */
  styleWords?: Record<string, string>
}

export interface IndexedTemplate {
  id: string
  names: string
  tagsText: string
  category: string
  facets: string
  styles: string
  uses: string
  styleWords: string
  descriptions: string
  text: string
  author: string
}

interface Packed {
  postings: Int32Array<ArrayBuffer>
  offsets: Int32Array<ArrayBuffer>
}

/** The words without CJK of some documents, and each document's field lengths. */
export interface StagedWords extends Packed {
  /** Words in first-occurrence order, one per line in the file's UTF-8 key section. */
  keys: string
  /** different words of each document's fields, `FIELDS.length` per document */
  lengths: Int32Array<ArrayBuffer>
}

/** The CJK words of some documents, by their numbers (`cjkPairKey`). */
export interface StagedCjk extends Packed {
  keys: Float64Array<ArrayBuffer>
}

export function tokenize(text: string): string[]
export const CJK_CODE_LENGTH: 4
export const CJK_CODED_RE: RegExp
export function codeCjk(token: string): string
export function indexTokens(text: string): string[]
export function isCodedCjk(term: string): boolean
export function wordLength(term: string): number
export const FIELDS: readonly [
  'names',
  'tagsText',
  'category',
  'facets',
  'styles',
  'uses',
  'styleWords',
  'descriptions',
  'text',
  'author',
]
export function toIndexed(
  meta: TemplateMeta,
  extra?: SearchExtra,
  styleWords?: Record<string, string>,
): IndexedTemplate
export function styleWords(metas: TemplateMeta[], resources?: SearchResources): Set<string>
export class Stager {
  add(text: IndexedTemplate, doc: number): void
  cjk(text: IndexedTemplate, doc: number): void
  packWords(): StagedWords
  packCjk(): StagedCjk
}
