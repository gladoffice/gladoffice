// SPDX-License-Identifier: Apache-2.0
import { cNvPrIdsInXml } from '../animation'
import type { PackageArchive } from '../zip'

/** After a comment or a slide is deleted: an author with no comment left in the deck goes too,
 * from the table of the classic comments and from that of PowerPoint 365's, which also holds
 * the person's account. */
export function dropUnusedAuthors(archive: PackageArchive): void {
  const comments = [...archive.entries.keys()]
    .filter((path) => /comment[^/]*\.xml$/i.test(path))
    .map((path) => archive.readText(path)!.toLowerCase())
  // PowerPoint 365 names a person also by a like, a reaction or a task given to them
  const used = (id: string) =>
    comments.some((xml) => xml.includes(id.startsWith('{') ? id.toLowerCase() : `authorid="${id}"`))
  for (const path of ['ppt/commentAuthors.xml', 'ppt/authors.xml']) {
    const xml = archive.readText(path)
    const next = xml?.replace(
      /<(p:cmAuthor|p188:author)\s(?:[^>]*\s)?id="([^"]*)"(?:[^>]*\/>|[^>]*>[\s\S]*?<\/\1>)/g,
      (author, _tag, id: string) => (used(id) ? author : ''),
    )
    if (next !== undefined && next !== xml)
      archive.entries.set(path, new TextEncoder().encode(next))
  }
}

export function detachComments(
  archive: PackageArchive,
  path: string,
  previous: string,
  current: string,
) {
  const xml = archive.readText(path)
  if (!xml) return
  const removed = cNvPrIdsInXml(previous)
  for (const id of cNvPrIdsInXml(current)) removed.delete(id)
  if (!removed.size) return
  const next = xml.replace(
    /<ac:(de|tx)MkLst\b[^>]*>([\s\S]*?<pc:sldMk\b[^>]*\/>)([\s\S]*?)<\/ac:\1MkLst>/g,
    (list, _kind, slide: string, anchor: string) => {
      for (const m of anchor.matchAll(/<ac:\w+Mk\b[^>]*\sid="(\d+)"/g))
        if (removed.has(Number(m[1])))
          return `<pc:sldMkLst xmlns:pc="http://schemas.microsoft.com/office/powerpoint/2013/main/command">${slide}</pc:sldMkLst>`
      return list
    },
  )
  if (next !== xml) archive.entries.set(path, new TextEncoder().encode(next))
}
