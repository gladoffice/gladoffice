// SPDX-License-Identifier: Apache-2.0
/** Rename relationship references in one pass, so a new id is never taken for another's old one. */
export function renameRids(xml: string, renamed: ReadonlyMap<string, string>): string {
  return xml.replace(/\br:(embed|link|id)="([^"]+)"/g, (all, attr: string, rid: string) =>
    renamed.has(rid) ? `r:${attr}="${renamed.get(rid)}"` : all,
  )
}
