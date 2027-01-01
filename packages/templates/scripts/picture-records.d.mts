// SPDX-License-Identifier: MIT
// Types for picture-records.mjs (plain JavaScript, run by Node and bundled by the shell).
import type { TextSide } from './picture-measure.mjs'
import type {
  PictureForm,
  PictureMedium,
  PictureType,
} from '@gladoffice/platform/picture-mediums.mjs'
import { PICTURE_TYPES, mediumType, ofPictureType } from '@gladoffice/platform/picture-mediums.mjs'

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
  /** drawn nearest-neighbour at any size: a pixel picture (IMAGES.md §11c) */
  pixelated?: true
  library?: false
  reason?: 'role' | 'decoration' | 'kind' | 'listed' | 'unused' | 'pixel'
  kind?: PictureKind
  orientation?: 'landscape' | 'portrait' | 'square'
  /** the palette's colour names, most area first */
  colours?: ColourName[]
  /** text can sit on it (`textSide` is not `none`) */
  copySpace?: true
  /** the lexicon concepts of its subject sentence, absent when none */
  keywords?: string[]
  /** how it is made, absent when unknown */
  medium?: PictureMedium
}

/** How a picture is rendered and what it is (IMAGES.md §12), and the Type filter over both. */
export type { PictureForm, PictureMedium, PictureType }
export { PICTURE_TYPES, mediumType, ofPictureType }

/** What a picture is (IMAGES.md §12). */
export type PictureKind = 'picture' | 'texture' | 'pattern' | 'graphic' | 'decoration' | 'logo'

import type { ColourName } from '@gladoffice/platform/picture-colours.mjs'
export type { ColourName }

/** The lexicon's concepts as the keyword matcher takes them. */
export interface ConceptSet {
  set: Set<string>
  longest: number
}

export interface LibrarySources {
  listed?: Record<string, string>
  subjects?: Record<string, string>
  subjectOf?: (sentence: string | undefined, name: string) => string | undefined
  concepts?: ConceptSet
  /** reviewed medium labels (`assets/picture-mediums.json`): name → medium */
  mediums?: Record<string, string>
  /** each style's medium (style id → medium, `styleMediumsOf`) */
  styleMediums?: Record<string, string>
}

/**
 * A row of a browser index shard:
 * `[name, styles, aspect × 100, textSide, flags, subject, kind, colours, keywords, uses, day, medium]`
 * (`uses` and `day` for the browse order, `medium` a position in `mediums` or -1; older
 * indexes lack them).
 */
export type IndexRow = [
  string,
  number[],
  number,
  number,
  number,
  number,
  number,
  number,
  number[],
  number?,
  number?,
  number?,
]

/** `library/index.json` */
export interface IndexHead {
  version: number
  sides: TextSide[]
  styles: string[]
  shard: number[]
  shards: string[]
  /** for each shard, its files (`<shard>`, `<shard>-2`…) */
  parts: string[][]
  /** the shards of the pictures that are not suggested */
  extra: string[]
  subjects: string[]
  /** for each subject, the positions of its similar subjects */
  similar: number[][]
  kinds: PictureKind[]
  colours: ColourName[]
  /** the mediums, in the order rows name them */
  mediums?: PictureMedium[]
  /** how many keyword shards (`keywords-<n>.json`) the token index has */
  keywordShards: number
  /** the import days (`createdAt`), newest first */
  days?: string[]
  /** the languages of the pictures' texts (`alt.<lang>.<n>.json`) */
  altLangs?: string[]
  /**
   * on the template site only: the folder `library/<rev>/` that holds this head's other files,
   * whose rows point into this head's tables by position
   */
  rev?: string
}

/**
 * `library/keywords-<n>.json`: folded keyword tokens → the positions of their keywords (one
 * number, or rising positions each after the first as its distance from the one before).
 */
export type KeywordShard = Record<string, number | number[]>

export const ALT_PARTS: number

/** The gzip budget of one keyword shard. */
export const KEYWORD_SHARD_GZIP: number

/** `library/names.<lang>.json`: the browser's names in one language. */
export interface IndexNames {
  /** subject group id → name */
  groups: Record<string, string>
  /** in the order of `IndexHead.subjects` */
  subjects: string[]
  /** in the order of `IndexHead.styles` */
  styles: string[]
}

export const LIBRARY_VERSION: number
export const LIBRARY_REASONS: readonly string[]
export const PIXEL_ORIGIN: 'pixel'
export const NON_LIBRARY_KINDS: readonly string[]
export const NON_LIBRARY_ROLES: readonly string[]
export const INDEX_VERSION: number
export const INDEX_FLAGS: Readonly<{
  cropSquareTight: number
  cutout: number
  thumb: number
  notSuggested: number
  typical: number
  photo: number
  illustration: number
  texture: number
  pixelated: number
}>
export const PICTURE_KINDS: readonly PictureKind[]
export const COLOUR_NAMES: readonly ColourName[]
export const PICTURE_MEDIUMS: readonly PictureMedium[]
export function ruleMedium(
  name: string,
  asset: { kind?: string; prompt?: string; origin?: string },
  styleMediums?: Record<string, string>,
): PictureMedium | undefined
export function styleMediumsOf(
  styles: Iterable<{ id: string; category?: string }>,
): Record<string, PictureMedium>
export const OTHER_SHARD: string
export const EXTRA_SHARD: string
export function orientationOf(aspect: number): 'landscape' | 'portrait' | 'square'
export function colourNames(palette: string[]): ColourName[]
export function colourName(hex: string): ColourName | undefined
export function conceptSet(list: Iterable<string>): ConceptSet
export function keywordsOf(sentence: string | undefined, concepts: ConceptSet): string[]
export function measuredFields(measured: { palette: string[]; textSide: TextSide }): {
  colours: ColourName[]
  copySpace?: true
}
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
  options?: {
    size?: (text: string) => number
    budget?: number
    /** gzip bytes of one keyword shard (default `KEYWORD_SHARD_GZIP`) */
    keywordBudget?: number
    uses?: Map<string, number>
    manifest?: Record<string, { createdAt?: string; origin?: string; kind?: string }>
  },
): Record<string, unknown>
export function libraryNames(
  head: { subjects: string[]; styles: string[] },
  subjectData: {
    groups: {
      id: string
      name: Record<string, string>
      subjects: { id: string; name: Record<string, string> }[]
    }[]
  },
  styleNames: Record<string, Record<string, string>>,
  langs: readonly string[],
  generated?: (lang: string, name: string) => string | undefined,
): Record<string, IndexNames>
export function serializeExclusions(listed: Record<string, string>): string
