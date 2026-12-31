// SPDX-License-Identifier: MIT
// Types of uses-core.mjs (template uses).
export function setUsesText(text: string, uses: string[]): string
export function setIdsText(text: string, key: string, ids: string[]): string
export function labelProblems(
  rows: { id: string; u?: string[]; uses?: string[] }[],
  ids: Set<string>,
  known: Set<string>,
): string[]
export function labelInput(t: {
  id: string
  category: string
  name: string
  description?: string
  tags?: string[]
  occasions?: string[]
  uses?: string[]
}): { id: string; c: string; n: string; d: string; t: string[]; o?: string[]; x?: string[] }
export function vocabularyText(
  rows: { id: string; group: string; en: string; definition: string }[],
): string
