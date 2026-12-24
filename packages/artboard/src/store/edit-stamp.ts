// SPDX-License-Identifier: Apache-2.0
import type { ArtboardDocument } from '../types'

/** the stamp each late part of an edit already made replaced, by the part's own */
const replaced = new Map<number, number>()

/** a stamp for a late part of an edit already made (template music, a page made by itself) */
export function amendedStamp(was: number): number {
  const stamp = Math.max(Date.now(), was + 1)
  replaced.set(stamp, was)
  return stamp
}

/** the stamp of the last edit someone made: a late part of it is no edit of anybody's */
export function editStamp({ updatedAt }: ArtboardDocument): number {
  let stamp = updatedAt
  for (let was = replaced.get(stamp); was !== undefined; was = replaced.get(stamp)) stamp = was
  return stamp
}
