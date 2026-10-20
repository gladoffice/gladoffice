// SPDX-License-Identifier: MIT
// Types of split-looks-core.mjs (looks out of styles).
export type IdMap = Record<string, { kind: 'look' | 'alias' | 'style' | string; to?: string }>
export interface VocabularyRow {
  id: string
  group: string
  en: string
  zh: string
}
export function splitIds(
  ids: string[],
  map: IdMap,
  aliases?: Record<string, string>,
  looks?: string[],
): { styles: string[]; looks: string[] }
export function splitTemplateText(
  text: string,
  map: IdMap,
  aliases?: Record<string, string>,
): string
export function lookVocabulary(
  map: IdMap,
  rows: (VocabularyRow & { byeskills?: boolean })[],
  names: Record<string, Record<string, string[]>>,
): { rows: VocabularyRow[]; names: Record<string, Record<string, string[]>> }
export function serializeRows(rows: VocabularyRow[]): string
export function serializeNames(table: Record<string, string[]>): string
