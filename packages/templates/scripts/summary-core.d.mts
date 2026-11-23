// SPDX-License-Identifier: MIT
// Types for summary-core.mjs (plain JavaScript, run by Node and bundled by the shell).

/** a file of columns: field → one value per row, or a table of distinct values and indexes */
export type Columns = Record<string, unknown[] | { v: unknown[]; i: number[] }>

export interface SummaryEntry {
  id: string
  category: string
  tr?: string[]
  occasions?: string[]
  importance?: number
}

export function encodeSummary(metas: readonly SummaryEntry[]): Columns
export function decodeSummary(file: Columns): SummaryEntry[]

export function encodeShelf(
  cards: readonly { id: string; i18n?: Record<string, { name?: string }> }[],
  summary: readonly { id: string }[],
): Columns
export function decodeShelf(
  file: Columns,
  summary: readonly SummaryEntry[],
): (SummaryEntry & Record<string, unknown>)[]
