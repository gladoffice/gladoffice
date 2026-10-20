// SPDX-License-Identifier: Apache-2.0
/** FNV-1a of a string: style prompt buckets and texture seeds. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}
