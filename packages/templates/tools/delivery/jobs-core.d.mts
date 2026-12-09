// SPDX-License-Identifier: MIT
// Types of jobs-core.mjs (the model jobs of a template delivery).
type Json = Record<string, unknown>
type Template = Json & { id: string; pages: Json[] }

export const KINDS: Record<string, { model: string; effort: string; size: number }>
export function batchOf(ids: string[], spec: string): string[]
export function shards<T>(items: T[], size: number): T[][]
export function shardName(kind: string, n: number): string
export function flatElements(
  elements: Json[] | undefined,
  dx?: number,
  dy?: number,
): { el: Json; x: number; y: number }[]
export function promptLines(prompt: string | undefined, max?: number): string | undefined
export function labelled(prompt: string | undefined, label: string): string | undefined
export function subjectOf(prompt: string | undefined): string | undefined
export function codeArtNotes(source: string | undefined, max?: number): string | undefined
export function styleEvidence(
  t: Template,
  ctx: {
    manifest?: Record<string, Json>
    families?: Record<string, { category?: string }>
    source?: (path: string) => string | undefined
  },
): Json & {
  fonts: string[]
  largestTextToShortSide: number
  elements: Json
  pictures: Json
  assets: (Json & { prompt?: string; codeArt?: string })[]
}
export function canvasText(t: Template, max?: number): string
export function pictureFacts(t: Template, manifest: Record<string, Json>): Json[]
export function tagsEnInput(
  t: Template,
  ctx: {
    manifest: Record<string, Json>
    styleName: (id: string) => Json | undefined
    und?: boolean
  },
): Json & { detectedLang?: string; text: string; pictures?: Json[] }
export function tagsI18nInput(
  t: Template,
  ctx: { styleName: (id: string) => Json | undefined },
): Json
export function checkStylesLooks(
  output: unknown,
  ids: string[],
  vocab: {
    styles: Map<string, string>
    looks: Map<string, string>
    aliases?: Record<string, string>
  },
): { problems: string[]; result: Record<string, { styles: string[]; looks: string[] }> }
export function tagListProblems(
  where: string,
  list: unknown,
  options?: { min?: number; max?: number; zh?: boolean },
): string[]
export function checkTagsEn(
  output: unknown,
  ids: string[],
  options?: { lang?: Record<string, string>; und?: string[] },
): string[]
export function checkTagsI18n(output: unknown, ids: string[]): string[]
export function checkLexicon(output: unknown, concepts: string[]): string[]
export function checkDeco(output: unknown, keys: string[]): string[]
export function checkRoles(output: unknown, ids: string[]): string[]
export function setMember(
  text: string,
  path: string[],
  key: string,
  value: unknown,
  options?: { after?: string; like?: string },
): string
export function guardedEdit(
  text: string,
  edit: (text: string) => string,
  expected: (parsed: Json) => unknown,
): string
export function setRole(
  text: string,
  page: string | number,
  elementId: string,
  role: string | null,
): string

/** the contact sheets of the styles-looks job: 3 × 2 templates */
export const SHEET: { cols: number; rows: number; width: number; height: number }
/** the pages (0-based) the styles-looks job renders: the first, the middle and the last */
export function samplePages(n: number): number[]
/** where each template of a shard is shown: its renders, its contact sheet and its cell (1-based) */
export function sheetPlan(templates: { id: string; pages: unknown[] }[]): {
  id: string
  pages: number
  renders: string[]
  sheet: string
  cell: number
}[]
/** a template's JSON text with its palette completed, only `palette` changed, or null */
export function completePaletteText(text: string): string | null
/** `values` written like the array `node` of `text` is (one line or one item per line) */
export function formatArrayLike(
  text: string,
  node:
    | { type: string; start: number; end: number; items: { start: number; end: number }[] }
    | null
    | undefined,
  values: unknown[],
): string
/** a template's JSON text with members of its `i18n` entries set (language → member → value) */
export function setI18nMembers(
  text: string,
  entries: Record<string, Record<string, unknown>>,
): string
