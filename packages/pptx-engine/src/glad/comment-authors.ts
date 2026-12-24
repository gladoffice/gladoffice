// SPDX-License-Identifier: Apache-2.0
import type { PackageArchive } from '../zip'

/** After a comment or a slide is deleted: an author with no comment left in the deck goes too,
 * from the table of the classic comments and from that of PowerPoint 365's, which also holds
 * the person's account. */
export function dropUnusedAuthors(archive: PackageArchive): void {
  const used = new Set<string>()
  for (const path of archive.entries.keys())
    if (/comment[^/]*\.xml$/i.test(path))
      for (const [, id] of archive.readText(path)!.matchAll(/\bauthorId="([^"]*)"/g)) used.add(id!)
  for (const path of ['ppt/commentAuthors.xml', 'ppt/authors.xml']) {
    const xml = archive.readText(path)
    const next = xml?.replace(
      /<(p:cmAuthor|p188:author)\s(?:[^>]*\s)?id="([^"]*)"(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)/g,
      (author, _tag, id: string) => (used.has(id) ? author : ''),
    )
    if (next !== undefined && next !== xml)
      archive.entries.set(path, new TextEncoder().encode(next))
  }
}
