// SPDX-License-Identifier: Apache-2.0
import { ensureAuthor } from '../comments'
import { ensurePageMaster } from '../page-master'
import type { PackageArchive } from '../zip'

export interface SlideLinks {
  local?: boolean
  slide: string
  master?: string
}

// Following a notes page back to its slide would copy the whole presentation graph.
export function slideTargets(archive: PackageArchive, links: SlideLinks, path: string) {
  const targets = new Map<string, string>()
  targets.set(links.slide, path)
  if (links.master)
    targets.set(links.master, links.local ? links.master : ensurePageMaster(archive, 'notes')!)
  return targets
}

export function renewCommentIds(archive: PackageArchive, path: string) {
  const xml = archive.readText(path)!
  const copy = xml
    .replace(/<p:cm\s[^>]*\bauthorId="(\d+)"[^>]*>/g, (tag, author) => {
      const { nextIdx } = ensureAuthor(archive, Number(author), '')
      return tag.replace(/\bidx="\d+"/, () => `idx="${nextIdx}"`)
    })
    .replace(
      /(<\w+:(?:cm|reply)\b[^>]*?\sid=")\{[^"]+\}/g,
      (_, head) => `${head}{${globalThis.crypto.randomUUID().toUpperCase()}}`,
    )
  archive.entries.set(path, new TextEncoder().encode(copy))
}
