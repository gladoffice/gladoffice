// SPDX-License-Identifier: MIT
// Types for shelf-core.mjs (plain JavaScript, run by Node and bundled by the shell).

export const SHELF_CATEGORIES: string[]
export const SHELF_POOL: number
export const MEASURED_DAY: string
export const SHELF_LANGS: string[]
export const SHELF_VIDEO: string

export function withShelfVideo<T extends { id: string; category: string }>(
  items: T[],
  candidates: readonly T[],
): T[]

interface PoolMeta {
  id: string
  lang?: string
  images?: number
  photos?: number
}

export function shelfPool<T extends PoolMeta>(
  index: T[],
  locale: string,
  size: number,
  curated?: string[],
): T[]
