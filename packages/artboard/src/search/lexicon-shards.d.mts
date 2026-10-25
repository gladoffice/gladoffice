// SPDX-License-Identifier: Apache-2.0
export const CJK_RE: RegExp
export const MAX_CJK_WORD: number
export function foldDiacritics(text: string): string
export function lexiconBucket(term: string, count: number): number
export function lexiconQueryShards(query: string, count: number): number[]
