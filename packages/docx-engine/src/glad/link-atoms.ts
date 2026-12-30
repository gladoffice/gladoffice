// SPDX-License-Identifier: Apache-2.0
// The link around a run that is no text: an equation, a note reference, an index entry, a field.
import type { Run } from '../types'

export function pictureHref(xml: string, rels: ReadonlyMap<string, { target: string }>) {
  const id =
    /<a:hlinkClick\b[^>]*\br:id\s*=\s*["']([^"']+)/.exec(xml)?.[1] ??
    /<w:hyperlink\b[^>]*\br:id\s*=\s*["']([^"']+)[^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*?<w:drawing\b/.exec(
      xml,
    )?.[1]
  return id ? rels.get(id)?.target : undefined
}

/** gives the atoms among `runs` from `first` on the link they stand in; the save writes it again */
export function linkAtoms(runs: Run[], first: number, link: Run['link']): void {
  if (!link) return
  for (let i = first; i < runs.length; i++) {
    const run = runs[i]!
    const mark = run.linkBegin !== undefined || run.linkEnd || run.rangeMark
    if (!run.link && !mark) runs[i] = { ...run, link }
  }
}
