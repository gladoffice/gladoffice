// SPDX-License-Identifier: MIT
// Types for merge-by-style.mjs (docs/spec/svg-asset-library.md, 13, Joins keep the paint order).

type El = Record<string, any>
/** the paint of a shape that may join others, else null */
export function styleKey(s: El): string | null
/** a shape's path in its parent's units */
export function parentPath(s: El): string
/** a path in parent units, in % of the box x, y, w, h */
export function ownPath(d: string, x: number, y: number, w: number, h: number): string
/** shapes of one paint as one shape, painted where the first of them is */
export function mergeRun<T extends El>(run: T[]): T
/** runs of consecutive shapes of one paint joined */
export function mergeChildren<T extends El>(kids: T[]): T[]
/** every shape of one paint joined into as few shapes as the paint order allows */
export function mergeAllByStyle<T extends El>(kids: T[]): T[]
